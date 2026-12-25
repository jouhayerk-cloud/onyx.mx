import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { drawArCard } from '../../lib/arCard';
import type { C as Tracker } from '../../vendor/mindar/mindar-image';

/** Length of the piece on a printed card, in card widths. True size is the phone's own room view. */
const PIECE_ON_CARD = 1.1;

/** What the camera has to look for, as MindAR reads it: the parts of the card that follow from the piece, so not its texts. */
export async function compileCard(tag: string, hexMap: string): Promise<Uint8Array> {
    const card = document.createElement('canvas');
    if (!drawArCard(card, hexMap, { tag, tagLine: '', title: '', character: '', size: '', ink: '#1a1614', dots: 'round' })) throw new Error('No colour map');
    // Half size: enough detail for a hand-held card, and quick to compile on a phone.
    const small = document.createElement('canvas');
    small.width = card.width / 2;
    small.height = card.height / 2;
    small.getContext('2d')!.drawImage(card, 0, 0, small.width, small.height);
    const { a: Compiler } = await import('../../vendor/mindar/mindar-image.js');
    const compiler = new Compiler();
    await compiler.compileImageTargets([small], () => {});
    return compiler.exportData();
}

/** One piece on one canvas: turning on a dark ground, or standing on the printed card in front of the camera. */
export class ArScene {
    private renderer: THREE.WebGLRenderer;
    private scene = new THREE.Scene();
    private camera = new THREE.PerspectiveCamera(35, 1, 0.01, 50);
    private controls: OrbitControls;
    /** The model, 1 unit long, base at y = 0. */
    private piece = new THREE.Group();
    /** Follows the card: 1 unit = card width, origin at its centre, z out of the paper. */
    private card = new THREE.Group();
    private video: HTMLVideoElement | null = null;
    private tracker: Tracker | null = null;
    private frameSize = { width: 1, height: 1 };
    private session = 0;
    private spin: { id: number; x: number } | null = null;

    constructor(private host: HTMLElement) {
        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        host.appendChild(this.renderer.domElement);
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
        pmrem.dispose();
        this.card.matrixAutoUpdate = false;
        this.scene.add(this.card);
        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enablePan = false;
        this.controls.enableDamping = true;
        this.controls.autoRotateSpeed = 1.2;
        this.controls.minDistance = 1;
        this.controls.maxDistance = 4;
        window.addEventListener('resize', this.resize);
        const canvas = this.renderer.domElement;
        canvas.addEventListener('pointerdown', this.onDown);
        canvas.addEventListener('pointermove', this.onMove);
        for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, this.onUp);
        this.showPiece();
        this.renderer.setAnimationLoop(() => {
            if (this.controls.enabled) this.controls.update();
            this.renderer.render(this.scene, this.camera);
        });
    }

    async load(url: string) {
        const { scene } = await new GLTFLoader().loadAsync(url);
        const box = new THREE.Box3().setFromObject(scene);
        const size = box.getSize(new THREE.Vector3());
        const centre = box.getCenter(new THREE.Vector3());
        scene.position.sub(new THREE.Vector3(centre.x, box.min.y, centre.z));
        const unit = new THREE.Group();
        unit.scale.setScalar(1 / Math.max(size.x, size.y, size.z));
        unit.add(scene);
        this.piece.add(unit);
        this.controls.target.set(0, size.y / Math.max(size.x, size.y, size.z) / 2, 0);
    }

    /** The piece by itself, turning slowly. */
    showPiece() {
        this.stopCamera();
        this.scene.add(this.piece);
        this.piece.position.set(0, 0, 0);
        this.piece.rotation.set(0, 0, 0);
        this.piece.scale.setScalar(1);
        this.camera.position.set(0.8, 1.1, 1.45);
        this.controls.enabled = true;
        this.controls.autoRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.resize();
    }

    /** Lying card: the piece stands on the paper. Standing card: it floats upright in front of its lower edge. */
    placeOnCard(standing: boolean) {
        this.piece.rotation.set(standing ? 0 : Math.PI / 2, 0, 0);
        this.piece.position.set(0, standing ? -0.5 : 0, standing ? 0.3 : 0);
    }

    /** Camera picture with the piece on the card. Resolves when the camera runs; `onSeen` tells when the card is found or lost. */
    async showCard(target: Promise<Uint8Array>, standing: boolean, onSeen: (seen: boolean) => void) {
        this.stopCamera();
        const session = this.session;
        const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment' } });
        // Started again or closed during the permission question: this camera is not ours any more.
        if (session !== this.session) { stream.getTracks().forEach(t => t.stop()); return; }
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        this.video = video;
        await new Promise(done => { video.onloadedmetadata = done; });
        await video.play();
        if (session !== this.session) return;
        // MindAR reads the picture through these attributes.
        video.width = video.videoWidth;
        video.height = video.videoHeight;
        this.frameSize = { width: video.videoWidth, height: video.videoHeight };
        this.host.prepend(video);

        const { C } = await import('../../vendor/mindar/mindar-image.js');
        if (session !== this.session) return;
        const post = new THREE.Matrix4();
        this.card.visible = false;
        const tracker = new C({
            inputWidth: video.videoWidth,
            inputHeight: video.videoHeight,
            onUpdate: ({ type, worldMatrix }) => {
                if (type !== 'updateMatrix' || session !== this.session) return;
                if (worldMatrix) this.card.matrix.fromArray(worldMatrix).multiply(post);
                if (this.card.visible !== !!worldMatrix) onSeen(!!worldMatrix);
                this.card.visible = !!worldMatrix;
            },
        });
        this.tracker = tracker;
        const mind = await target;
        if (session !== this.session) return;
        const { dimensions: [[w, h]] } = tracker.addImageTargetsFromBuffer(mind);
        post.compose(new THREE.Vector3(w / 2, h / 2, 0), new THREE.Quaternion(), new THREE.Vector3(w, w, w));

        this.controls.enabled = false;
        this.piece.scale.setScalar(PIECE_ON_CARD);
        this.placeOnCard(standing);
        this.card.add(this.piece);
        this.camera.position.set(0, 0, 0);
        this.camera.quaternion.identity();
        this.resize();
        await tracker.dummyRun(video);
        if (session === this.session) tracker.processVideo(video);
    }

    dispose() {
        this.stopCamera();
        window.removeEventListener('resize', this.resize);
        this.renderer.setAnimationLoop(null);
        this.controls.dispose();
        this.renderer.dispose();
        this.renderer.domElement.remove();
    }

    private stopCamera() {
        this.session++;
        this.tracker?.stopProcessVideo();
        this.tracker?.dispose();
        this.tracker = null;
        (this.video?.srcObject as MediaStream | null)?.getTracks().forEach(t => t.stop());
        this.video?.remove();
        this.video = null;
    }

    private resize = () => {
        const { clientWidth: w, clientHeight: h } = this.host;
        if (!w || !h) return;
        this.renderer.setSize(w, h);
        this.camera.aspect = w / h;
        if (this.tracker && this.video) {
            // The camera picture covers the screen: match the 3D lens to the part of it that shows.
            const cover = Math.max(w / this.frameSize.width, h / this.frameSize.height);
            Object.assign(this.video.style, { width: `${this.frameSize.width * cover}px`, height: `${this.frameSize.height * cover}px` });
            const p = this.tracker.getProjectionMatrix();
            this.camera.fov = 2 * Math.atan(h / (p[5] * this.frameSize.height * cover)) * THREE.MathUtils.RAD2DEG;
            this.camera.near = 10;
            this.camera.far = 100000;
        } else {
            // A long piece must also fit across a narrow phone.
            this.camera.fov = Math.min(75, 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(17.5)) * Math.max(1, 1.1 / this.camera.aspect)) * THREE.MathUtils.RAD2DEG);
            this.camera.near = 0.01;
            this.camera.far = 50;
        }
        this.camera.updateProjectionMatrix();
    };

    /** On the card, a sideways drag turns the piece. */
    private onDown = (e: PointerEvent) => { if (this.tracker && !this.spin) this.spin = { id: e.pointerId, x: e.clientX }; };
    private onMove = (e: PointerEvent) => {
        if (this.spin?.id !== e.pointerId) return;
        this.piece.rotateY((e.clientX - this.spin.x) * 0.01);
        this.spin.x = e.clientX;
    };
    private onUp = (e: PointerEvent) => { if (this.spin?.id === e.pointerId) this.spin = null; };
}
