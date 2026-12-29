// Reusable Three.js studio specimen stage supporting scroll-scrubbed camera choreography
// and gentle turntable showcase mode. Direct pointer/wheel input always overrides scroll lock.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type SpecimenMode = 'scroll' | 'turntable';

export interface SpecimenSceneOptions {
    mode: SpecimenMode;
    theme: 'light' | 'dark';
    paused?: boolean;
    onInteractionChange?: (userControlled: boolean) => void;
}

interface CameraAct {
    t: number;
    azimuth: number; // radians
    polar: number; // radians from +Y
    distMul: number; // multiplier on responsive fitDistance
    targetYM: number; // fraction of normalized height
}

// 4-act studio sweep: establishing 3/4 -> close veining pass -> elevated form view -> back-quarter profile
const SCROLL_ACTS: CameraAct[] = [
    { t: 0.0, azimuth: 0.52, polar: 1.18, distMul: 1.0, targetYM: 0.48 },
    { t: 0.34, azimuth: 2.08, polar: 1.02, distMul: 0.8, targetYM: 0.54 },
    { t: 0.68, azimuth: 3.65, polar: 0.72, distMul: 0.96, targetYM: 0.46 },
    { t: 1.0, azimuth: 5.55, polar: 1.14, distMul: 1.04, targetYM: 0.48 },
];

function lerpActs(progress: number) {
    const p = Math.min(1, Math.max(0, progress));
    for (let i = 0; i < SCROLL_ACTS.length - 1; i++) {
        const a = SCROLL_ACTS[i];
        const b = SCROLL_ACTS[i + 1];
        if (p <= b.t) {
            const u = (p - a.t) / (b.t - a.t || 1);
            const e = u * u * (3 - 2 * u); // smoothstep easing between acts
            return {
                azimuth: THREE.MathUtils.lerp(a.azimuth, b.azimuth, e),
                polar: THREE.MathUtils.lerp(a.polar, b.polar, e),
                distMul: THREE.MathUtils.lerp(a.distMul, b.distMul, e),
                targetYM: THREE.MathUtils.lerp(a.targetYM, b.targetYM, e),
            };
        }
    }
    const last = SCROLL_ACTS[SCROLL_ACTS.length - 1];
    return {
        azimuth: last.azimuth,
        polar: last.polar,
        distMul: last.distMul,
        targetYM: last.targetYM,
    };
}

function makeContactShadowTexture(dark: boolean): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.04, size / 2, size / 2, size * 0.48);
    if (dark) {
        g.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
        g.addColorStop(0.5, 'rgba(0, 0, 0, 0.22)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else {
        g.addColorStop(0, 'rgba(15, 23, 42, 0.22)');
        g.addColorStop(0.52, 'rgba(15, 23, 42, 0.08)');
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

export class SpecimenScene {
    private renderer: THREE.WebGLRenderer;
    private scene = new THREE.Scene();
    private camera = new THREE.PerspectiveCamera(34, 1, 0.02, 40);
    private controls: OrbitControls;
    private holder = new THREE.Group();
    private modelRoot: THREE.Object3D | null = null;
    private shadowMesh: THREE.Mesh;
    private shadowMat: THREE.MeshBasicMaterial;
    private keyLight: THREE.DirectionalLight;
    private rimLight: THREE.DirectionalLight;
    private fillLight: THREE.HemisphereLight;
    private pmrem: THREE.PMREMGenerator;
    private envRT: THREE.WebGLRenderTarget;
    private resizeObserver: ResizeObserver;
    private loader = new GLTFLoader();
    private mode: SpecimenMode;
    private theme: 'light' | 'dark';
    private reducedMotion: boolean;
    private onInteractionChange?: (userControlled: boolean) => void;

    private modelDims = new THREE.Vector3(1, 0.5, 1);
    private fitDistance = 2.0;
    private targetScroll = 0;
    private currentAzimuth = SCROLL_ACTS[0].azimuth;
    private currentPolar = SCROLL_ACTS[0].polar;
    private currentDist = 2.0;
    private currentTargetY = 0.24;
    private userControlled = false;
    private loadToken = 0;
    private disposed = false;
    private paused = false;
    private hidden = typeof document !== 'undefined' ? document.hidden : false;
    private contextLost = false;
    private arriveStart = 0;
    private arriving = false;
    private arriveAzimuthOffset = 0;
    private static readonly ARRIVE_MS = 650;

    private spherical = new THREE.Spherical();
    private desiredPos = new THREE.Vector3();
    private desiredTarget = new THREE.Vector3();

    constructor(private host: HTMLElement, options: SpecimenSceneOptions) {
        this.mode = options.mode;
        this.theme = options.theme;
        this.onInteractionChange = options.onInteractionChange;
        this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

        this.renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
        });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = options.theme === 'dark' ? 1.12 : 1.04;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.domElement.className = 'sp3d-canvas';
        this.renderer.domElement.setAttribute('aria-hidden', 'true');
        host.appendChild(this.renderer.domElement);

        this.pmrem = new THREE.PMREMGenerator(this.renderer);
        this.envRT = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
        this.scene.environment = this.envRT.texture;

        this.fillLight = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, options.theme === 'dark' ? 0.45 : 0.72);
        this.scene.add(this.fillLight);

        this.keyLight = new THREE.DirectionalLight(0xfffaf0, options.theme === 'dark' ? 1.35 : 1.15);
        this.keyLight.position.set(2.4, 3.8, 2.2);
        this.scene.add(this.keyLight);

        this.rimLight = new THREE.DirectionalLight(0xdbeafe, options.theme === 'dark' ? 0.7 : 0.35);
        this.rimLight.position.set(-2.5, 1.8, -2.2);
        this.scene.add(this.rimLight);

        this.shadowMat = new THREE.MeshBasicMaterial({
            map: makeContactShadowTexture(options.theme === 'dark'),
            transparent: true,
            depthWrite: false,
        });
        this.shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), this.shadowMat);
        this.shadowMesh.rotation.x = -Math.PI / 2;
        this.shadowMesh.position.y = -0.002;
        this.scene.add(this.shadowMesh);

        this.scene.add(this.holder);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enablePan = false;
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.07;
        this.controls.minDistance = 0.65;
        this.controls.maxDistance = 4.5;
        this.controls.maxPolarAngle = Math.PI * 0.49;
        this.controls.autoRotate = options.mode === 'turntable' && !this.reducedMotion;
        this.controls.autoRotateSpeed = 1.1;

        this.renderer.domElement.addEventListener('pointerdown', this.handleUserInteract, { passive: true });
        this.renderer.domElement.addEventListener('wheel', this.handleUserInteract, { passive: true });
        this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);

        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(host);
        this.resize();
        this.applyTheme(options.theme);

        this.paused = Boolean(options.paused);
        document.addEventListener('visibilitychange', this.handleVisibility);
        this.syncLoop();
    }

    private handleVisibility = () => {
        this.hidden = document.hidden;
        this.syncLoop();
    };

    private syncLoop() {
        this.renderer.setAnimationLoop(
            !this.disposed && !this.paused && !this.hidden && !this.contextLost ? this.tick : null,
        );
    }

    setPaused(paused: boolean) {
        if (this.paused === paused) return;
        this.paused = paused;
        this.syncLoop();
    }

    private handleContextLost = (e: Event) => {
        e.preventDefault();
        this.contextLost = true;
        this.syncLoop();
    };

    private handleUserInteract = () => {
        if (!this.userControlled) {
            this.userControlled = true;
            if (this.mode === 'turntable') {
                this.controls.autoRotate = false;
            }
            this.onInteractionChange?.(true);
        }
    };

    setTheme(theme: 'light' | 'dark') {
        if (this.theme === theme || this.disposed) return;
        this.theme = theme;
        this.applyTheme(theme);
    }

    private applyTheme(theme: 'light' | 'dark') {
        const dark = theme === 'dark';
        this.renderer.toneMappingExposure = dark ? 1.12 : 1.04;
        this.fillLight.intensity = dark ? 0.45 : 0.72;
        this.fillLight.groundColor.setHex(dark ? 0x1e2228 : 0xcbd5e1);
        this.keyLight.intensity = dark ? 1.35 : 1.15;
        this.rimLight.intensity = dark ? 0.7 : 0.35;
        this.shadowMat.map?.dispose();
        this.shadowMat.map = makeContactShadowTexture(dark);
        this.shadowMat.needsUpdate = true;
    }

    setScrollProgress(progress: number) {
        this.targetScroll = Math.min(1, Math.max(0, progress));
    }

    resetToAuto() {
        this.userControlled = false;
        if (this.mode === 'turntable' && !this.reducedMotion) {
            this.controls.autoRotate = true;
        }
        if (this.mode === 'scroll' || this.reducedMotion) {
            const act = lerpActs(this.mode === 'scroll' && !this.reducedMotion ? this.targetScroll : 0);
            this.currentAzimuth = act.azimuth;
            this.currentPolar = act.polar;
            this.currentDist = this.fitDistance * act.distMul;
            this.currentTargetY = this.modelDims.y * act.targetYM;
            this.snapCamera();
        }
        this.onInteractionChange?.(false);
    }

    async load(url: string): Promise<void> {
        const token = ++this.loadToken;
        const gltf = await this.loader.loadAsync(url);
        if (this.disposed || token !== this.loadToken) {
            disposeObjectTree(gltf.scene);
            return;
        }

        if (this.modelRoot) {
            this.holder.remove(this.modelRoot);
            disposeObjectTree(this.modelRoot);
            this.modelRoot = null;
        }

        const root = gltf.scene;
        const rawBox = new THREE.Box3().setFromObject(root);
        const rawSize = rawBox.getSize(new THREE.Vector3());
        const rawCenter = rawBox.getCenter(new THREE.Vector3());
        const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z) || 1;
        const scale = 1 / maxDim;

        root.position.set(-rawCenter.x, -rawBox.min.y, -rawCenter.z);
        const wrapped = new THREE.Group();
        wrapped.scale.setScalar(scale);
        wrapped.add(root);

        this.modelRoot = wrapped;
        this.holder.add(wrapped);

        this.modelDims.set(rawSize.x * scale, rawSize.y * scale, rawSize.z * scale);
        const footW = Math.max(0.55, Math.min(1.6, Math.max(this.modelDims.x, this.modelDims.z) * 1.45));
        this.shadowMesh.scale.set(footW, footW, 1);

        this.recomputeFitDistance();
        const initAct = lerpActs(this.mode === 'scroll' && !this.reducedMotion ? this.targetScroll : 0);
        this.currentAzimuth = initAct.azimuth;
        this.currentPolar = initAct.polar;
        this.currentDist = this.fitDistance * initAct.distMul;
        this.currentTargetY = this.modelDims.y * initAct.targetYM;

        if (!this.reducedMotion) {
            this.arriveStart = performance.now();
            this.arriving = true;
            this.arriveAzimuthOffset = 0.32;
            this.holder.scale.setScalar(0.94);
            this.holder.rotation.y = this.arriveAzimuthOffset;
        } else {
            this.arriving = false;
            this.arriveAzimuthOffset = 0;
            this.holder.scale.setScalar(1);
            this.holder.rotation.y = 0;
        }

        this.snapCamera();
    }

    private recomputeFitDistance() {
        const aspect = this.camera.aspect || 1;
        const vFov = THREE.MathUtils.degToRad(this.camera.fov);
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
        const maxHoriz = Math.max(this.modelDims.x, this.modelDims.z, 0.35);
        const radius = Math.hypot(maxHoriz * 0.52, this.modelDims.y * 0.52);
        const dVert = (radius * 1.18) / Math.sin(vFov / 2);
        const dHoriz = (radius * 1.18) / Math.sin(Math.min(hFov, Math.PI * 0.85) / 2);
        let fit = Math.min(3.4, Math.max(1.25, Math.max(dVert, dHoriz)));
        // Frame low-profile horizontal pieces (canoes, shallow bowls) tighter in the hero stage.
        if (this.modelDims.y < 0.35) {
            fit = Math.max(1.05, fit * 0.78);
        }
        this.fitDistance = fit;
        this.controls.maxDistance = Math.max(3.8, this.fitDistance * 2.1);
        this.controls.minDistance = Math.max(0.6, this.fitDistance * 0.42);
    }

    private snapCamera() {
        this.desiredTarget.set(0, this.currentTargetY, 0);
        this.spherical.set(this.currentDist, this.currentPolar, this.currentAzimuth);
        this.desiredPos.setFromSpherical(this.spherical).add(this.desiredTarget);
        this.camera.position.copy(this.desiredPos);
        this.controls.target.copy(this.desiredTarget);
        this.controls.update();
    }

    private resize = () => {
        if (this.disposed) return;
        const w = this.host.clientWidth;
        const h = this.host.clientHeight;
        if (!w || !h) return;
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.fov = w / h < 0.8 ? 38 : 34;
        this.camera.updateProjectionMatrix();
        this.recomputeFitDistance();
        if (!this.userControlled && this.modelRoot) {
            const act = lerpActs(this.mode === 'scroll' && !this.reducedMotion ? this.targetScroll : 0);
            this.currentDist = this.fitDistance * act.distMul;
        }
    };

    private tick = () => {
        if (this.disposed) return;
        if (this.arriving && this.modelRoot) {
            const u = Math.min(1, Math.max(0, (performance.now() - this.arriveStart) / SpecimenScene.ARRIVE_MS));
            const ease = 1 - (1 - u) ** 3;
            this.holder.scale.setScalar(THREE.MathUtils.lerp(0.94, 1, ease));
            this.holder.rotation.y = THREE.MathUtils.lerp(this.arriveAzimuthOffset, 0, ease);
            if (u >= 1) {
                this.arriving = false;
                this.holder.scale.setScalar(1);
                this.holder.rotation.y = 0;
            }
        }
        if (this.mode === 'scroll' && !this.userControlled && !this.reducedMotion && this.modelRoot) {
            const act = lerpActs(this.targetScroll);
            const k = 0.085;
            this.currentAzimuth = THREE.MathUtils.lerp(this.currentAzimuth, act.azimuth, k);
            this.currentPolar = THREE.MathUtils.lerp(this.currentPolar, act.polar, k);
            this.currentDist = THREE.MathUtils.lerp(this.currentDist, this.fitDistance * act.distMul, k);
            this.currentTargetY = THREE.MathUtils.lerp(this.currentTargetY, this.modelDims.y * act.targetYM, k);
            this.desiredTarget.set(0, this.currentTargetY, 0);
            this.spherical.set(this.currentDist, this.currentPolar, this.currentAzimuth);
            this.desiredPos.setFromSpherical(this.spherical).add(this.desiredTarget);
            this.camera.position.copy(this.desiredPos);
            this.controls.target.copy(this.desiredTarget);
        }
        this.controls.update();
        this.renderer.render(this.scene, this.camera);
    };

    dispose() {
        this.disposed = true;
        this.loadToken++;
        document.removeEventListener('visibilitychange', this.handleVisibility);
        this.resizeObserver.disconnect();
        this.renderer.domElement.removeEventListener('pointerdown', this.handleUserInteract);
        this.renderer.domElement.removeEventListener('wheel', this.handleUserInteract);
        this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost, false);
        this.syncLoop();
        if (this.modelRoot) {
            disposeObjectTree(this.modelRoot);
            this.modelRoot = null;
        }
        this.shadowMesh.geometry.dispose();
        this.shadowMat.map?.dispose();
        this.shadowMat.dispose();
        this.envRT.dispose();
        this.pmrem.dispose();
        this.controls.dispose();
        this.renderer.dispose();
        this.renderer.domElement.remove();
    }
}
