// Single shared offscreen WebGL renderer for the catalog cover's 3D Type miniature grid.
// Snapshot-first: renders each tile ONCE into a crisp 3/4 hero frame when loaded (0% idle GPU).
// Animates ONLY the actively hovered tile at ~20 fps using ONE WebGL context for the entire grid.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export type MiniTheme = 'light' | 'dark';

export interface TileHandle {
    setHovered: (hovered: boolean) => void;
    setVisible: (visible: boolean) => void;
    dispose: () => void;
}

interface TileState {
    id: number;
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    glbUrl: string;
    model: THREE.Group | null;
    modelDims: THREE.Vector3;
    fitDistance: number;
    azimuth: number;
    tilt: number;
    hovered: boolean;
    visible: boolean;
    ready: boolean;
    failed: boolean;
    onReady: () => void;
    onError?: () => void;
}

const OFFSCREEN_W = 220;
const OFFSCREEN_H = 165;
const HOVER_INTERVAL_MS = 50; // ~20 fps only while hovered
const DEFAULT_POLAR = 1.12;
const MAX_CONCURRENT_LOADS = 2;

function makeShadowTexture(dark: boolean): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size * 0.48);
    if (dark) {
        g.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
        g.addColorStop(0.55, 'rgba(0, 0, 0, 0.18)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else {
        g.addColorStop(0, 'rgba(15, 23, 42, 0.22)');
        g.addColorStop(0.55, 'rgba(15, 23, 42, 0.08)');
        g.addColorStop(1, 'rgba(15, 23, 42, 0)');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

function disposeObjectTree(root: THREE.Object3D) {
    root.traverse(obj => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const mat of mats) {
            for (const val of Object.values(mat)) {
                if (val instanceof THREE.Texture) val.dispose();
            }
            mat.dispose();
        }
    });
}

class TypeMiniRendererEngine {
    private renderer: THREE.WebGLRenderer | null = null;
    private scene = new THREE.Scene();
    private camera = new THREE.PerspectiveCamera(32, OFFSCREEN_W / OFFSCREEN_H, 0.05, 20);
    private pivot = new THREE.Group();
    private shadowMesh: THREE.Mesh | null = null;
    private shadowMat: THREE.MeshBasicMaterial | null = null;
    private fillLight: THREE.HemisphereLight | null = null;
    private keyLight: THREE.DirectionalLight | null = null;
    private rimLight: THREE.DirectionalLight | null = null;
    private loader = new GLTFLoader();

    private modelCache = new Map<string, Promise<{ group: THREE.Group; dims: THREE.Vector3; fitDist: number }>>();
    private loadQueue: (() => void)[] = [];
    private activeLoads = 0;
    private tiles = new Map<number, TileState>();
    private nextId = 1;
    private rafId = 0;
    private lastTickMs = 0;
    private theme: MiniTheme = 'light';
    private paused = false;
    private contextLost = false;
    private hidden = typeof document !== 'undefined' ? document.hidden : false;
    private reducedMotion =
        typeof window !== 'undefined'
            ? (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
            : false;
    private tempSpherical = new THREE.Spherical();
    private tempTarget = new THREE.Vector3();

    private handleVisibility = () => {
        this.hidden = document.hidden;
        this.syncLoop();
    };

    private handleContextLost = (e: Event) => {
        e.preventDefault();
        this.contextLost = true;
        if (this.rafId) {
            cancelAnimationFrame(this.rafId);
            this.rafId = 0;
        }
    };

    private ensureRenderer() {
        if (this.renderer) return;
        this.contextLost = false;
        const renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            powerPreference: 'default',
            preserveDrawingBuffer: false,
        });
        renderer.setPixelRatio(1);
        renderer.setSize(OFFSCREEN_W, OFFSCREEN_H, false);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = this.theme === 'dark' ? 1.2 : 1.1;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
        this.renderer = renderer;

        // Lightweight 3-point studio lighting (no PMREM/RoomEnvironment cubemap for low VRAM)
        this.fillLight = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, this.theme === 'dark' ? 0.95 : 1.25);
        this.scene.add(this.fillLight);

        this.keyLight = new THREE.DirectionalLight(0xfffaf0, this.theme === 'dark' ? 1.9 : 1.65);
        this.keyLight.position.set(2.2, 3.6, 2.4);
        this.scene.add(this.keyLight);

        this.rimLight = new THREE.DirectionalLight(0xdbeafe, this.theme === 'dark' ? 1.05 : 0.65);
        this.rimLight.position.set(-2.4, 1.8, -2.0);
        this.scene.add(this.rimLight);

        this.shadowMat = new THREE.MeshBasicMaterial({
            map: makeShadowTexture(this.theme === 'dark'),
            transparent: true,
            depthWrite: false,
        });
        this.shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), this.shadowMat);
        this.shadowMesh.rotation.x = -Math.PI / 2;
        this.shadowMesh.position.y = -0.002;
        this.scene.add(this.shadowMesh);

        this.scene.add(this.pivot);
        document.addEventListener('visibilitychange', this.handleVisibility);
    }

    private computeFitDistance(dims: THREE.Vector3): number {
        const aspect = OFFSCREEN_W / OFFSCREEN_H;
        const vFov = THREE.MathUtils.degToRad(this.camera.fov);
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
        const maxHoriz = Math.max(dims.x, dims.z, 0.32);
        const radius = Math.hypot(maxHoriz * 0.52, dims.y * 0.52);
        const dVert = (radius * 1.18) / Math.sin(vFov / 2);
        const dHoriz = (radius * 1.18) / Math.sin(hFov / 2);
        let fit = Math.min(3.1, Math.max(1.22, Math.max(dVert, dHoriz)));
        if (dims.y < 0.32) fit = Math.max(1.08, fit * 0.84);
        return fit;
    }

    private enqueueLoad<T>(task: () => Promise<T>): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            const run = () => {
                this.activeLoads++;
                task().then(resolve, reject).finally(() => {
                    this.activeLoads--;
                    const next = this.loadQueue.shift();
                    if (next) next();
                });
            };
            if (this.activeLoads < MAX_CONCURRENT_LOADS) run();
            else this.loadQueue.push(run);
        });
    }

    private loadModel(url: string) {
        let p = this.modelCache.get(url);
        if (p) return p;
        p = this.enqueueLoad(() => this.loader.loadAsync(url)).then(gltf => {
            const root = gltf.scene;
            const box = new THREE.Box3().setFromObject(root);
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z) || 1;
            const scale = 1 / maxDim;

            root.position.set(-center.x, -box.min.y, -center.z);
            const group = new THREE.Group();
            group.scale.setScalar(scale);
            group.add(root);

            const dims = new THREE.Vector3(size.x * scale, size.y * scale, size.z * scale);
            return { group, dims, fitDist: this.computeFitDistance(dims) };
        }).catch(err => {
            this.modelCache.delete(url);
            throw err;
        });
        this.modelCache.set(url, p);
        return p;
    }

    private renderSingleTile(tile: TileState) {
        if (this.contextLost || !this.renderer || !tile.model || !this.shadowMesh) return;
        const dims = tile.modelDims;
        const foot = Math.max(0.55, Math.min(1.45, Math.max(dims.x, dims.z) * 1.38));
        this.shadowMesh.scale.set(foot, foot, 1);

        this.pivot.clear();
        this.pivot.add(tile.model);
        this.pivot.rotation.y = tile.azimuth;
        this.pivot.rotation.x = tile.tilt;

        this.tempTarget.set(0, dims.y * 0.48, 0);
        this.tempSpherical.set(tile.fitDistance, DEFAULT_POLAR, 0.35);
        this.camera.position.setFromSpherical(this.tempSpherical).add(this.tempTarget);
        this.camera.lookAt(this.tempTarget);

        this.renderer.render(this.scene, this.camera);

        const cw = tile.canvas.width;
        const ch = tile.canvas.height;
        tile.ctx.clearRect(0, 0, cw, ch);
        tile.ctx.drawImage(this.renderer.domElement, 0, 0, cw, ch);
    }

    private tick = (now: number) => {
        this.rafId = 0;
        if (this.contextLost || this.paused || this.hidden || !this.tiles.size) return;

        const dtMs = now - this.lastTickMs;
        if (dtMs < HOVER_INTERVAL_MS) {
            this.rafId = requestAnimationFrame(this.tick);
            return;
        }
        const dt = Math.min(0.1, Math.max(0.016, dtMs / 1000));
        this.lastTickMs = now;

        let anyHovered = false;
        for (const tile of this.tiles.values()) {
            if (!tile.hovered || !tile.visible || !tile.model || tile.failed) continue;
            anyHovered = true;
            tile.azimuth += 1.35 * dt;
            tile.tilt += (0.08 - tile.tilt) * Math.min(1, dt * 8);
            this.renderSingleTile(tile);
        }

        if (anyHovered && !this.reducedMotion) {
            this.rafId = requestAnimationFrame(this.tick);
        }
    };

    private syncLoop() {
        const hasHoveredReady = Array.from(this.tiles.values()).some(
            t => t.hovered && t.visible && t.ready && !t.failed,
        );
        if (this.contextLost || this.reducedMotion || this.paused || this.hidden || !hasHoveredReady) {
            if (this.rafId) {
                cancelAnimationFrame(this.rafId);
                this.rafId = 0;
            }
            return;
        }
        if (!this.rafId) {
            this.lastTickMs = performance.now();
            this.rafId = requestAnimationFrame(this.tick);
        }
    }

    registerTile(canvas: HTMLCanvasElement, glbUrl: string, onReady: () => void, onError?: () => void): TileHandle {
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            onError?.();
            return { setHovered() {}, setVisible() {}, dispose() {} };
        }

        this.ensureRenderer();
        const id = this.nextId++;
        const tile: TileState = {
            id,
            canvas,
            ctx,
            glbUrl,
            model: null,
            modelDims: new THREE.Vector3(1, 0.5, 1),
            fitDistance: 1.9,
            azimuth: 0.35 + ((id % 5) * 0.14 - 0.28),
            tilt: 0,
            hovered: false,
            visible: true,
            ready: false,
            failed: false,
            onReady,
            onError,
        };
        this.tiles.set(id, tile);

        this.loadModel(glbUrl).then(loaded => {
            if (!this.tiles.has(id) || this.contextLost) return;
            tile.model = loaded.group;
            tile.modelDims.copy(loaded.dims);
            tile.fitDistance = loaded.fitDist;
            tile.ready = true;
            // Render static crisp 3/4 snapshot once (0% idle GPU cost)
            this.renderSingleTile(tile);
            tile.onReady();
            this.syncLoop();
        }).catch(() => {
            if (!this.tiles.has(id)) return;
            tile.failed = true;
            tile.onError?.();
        });

        return {
            setHovered: (hovered: boolean) => {
                if (tile.hovered === hovered) return;
                tile.hovered = hovered;
                if (!hovered && tile.ready && !tile.failed) {
                    tile.tilt = 0;
                    this.renderSingleTile(tile);
                }
                this.syncLoop();
            },
            setVisible: (visible: boolean) => {
                tile.visible = visible;
                this.syncLoop();
            },
            dispose: () => {
                this.tiles.delete(id);
                if (!this.tiles.size) {
                    this.disposeAll();
                } else {
                    this.syncLoop();
                }
            },
        };
    }

    setTheme(theme: MiniTheme) {
        if (this.theme === theme) return;
        this.theme = theme;
        if (!this.renderer || this.contextLost) return;
        const dark = theme === 'dark';
        this.renderer.toneMappingExposure = dark ? 1.2 : 1.1;
        if (this.fillLight) {
            this.fillLight.intensity = dark ? 0.95 : 1.25;
            this.fillLight.groundColor.setHex(dark ? 0x1e2228 : 0xcbd5e1);
        }
        if (this.keyLight) this.keyLight.intensity = dark ? 1.9 : 1.65;
        if (this.rimLight) this.rimLight.intensity = dark ? 1.05 : 0.65;
        if (this.shadowMat) {
            this.shadowMat.map?.dispose();
            this.shadowMat.map = makeShadowTexture(dark);
            this.shadowMat.needsUpdate = true;
        }
        for (const tile of this.tiles.values()) {
            if (tile.ready && !tile.failed) {
                this.renderSingleTile(tile);
            }
        }
    }

    setPaused(paused: boolean) {
        this.paused = paused;
        this.syncLoop();
    }

    private disposeAll() {
        if (this.rafId) {
            cancelAnimationFrame(this.rafId);
            this.rafId = 0;
        }
        document.removeEventListener('visibilitychange', this.handleVisibility);
        this.renderer?.domElement.removeEventListener('webglcontextlost', this.handleContextLost, false);
        this.pivot.clear();
        for (const p of this.modelCache.values()) {
            p.then(({ group }) => disposeObjectTree(group)).catch(() => {});
        }
        this.modelCache.clear();
        this.loadQueue = [];
        this.shadowMesh?.geometry.dispose();
        this.shadowMat?.map?.dispose();
        this.shadowMat?.dispose();
        this.renderer?.dispose();
        this.renderer = null;
        this.shadowMesh = null;
        this.shadowMat = null;
        this.fillLight = null;
        this.keyLight = null;
        this.rimLight = null;
        this.scene.clear();
    }
}

const engine = new TypeMiniRendererEngine();

export const registerTile = (
    canvas: HTMLCanvasElement,
    glbUrl: string,
    onReady: () => void,
    onError?: () => void,
) => engine.registerTile(canvas, glbUrl, onReady, onError);

export const setTheme = (theme: MiniTheme) => engine.setTheme(theme);
export const setPaused = (paused: boolean) => engine.setPaused(paused);
