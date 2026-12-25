// MindAR 1.2.5, https://github.com/hiukim/mind-ar-js (MIT, see LICENSE): dist/controller-mGt1s8dJ.js and ui-fBadYuor.js, unchanged.
// Copied instead of installed: the npm package needs a native `canvas` build that the deploy has no use for, and its
// three.js wrapper imports sRGBEncoding, which three removed. C = Controller (tracking), a = Compiler (makes .mind files).
export class C {
    constructor(options: { inputWidth: number; inputHeight: number; maxTrack?: number; onUpdate: (data: { type: string; targetIndex: number; worldMatrix: number[] | null }) => void });
    addImageTargetsFromBuffer(mind: Uint8Array): { dimensions: [number, number][] };
    dummyRun(video: HTMLVideoElement): Promise<void>;
    processVideo(video: HTMLVideoElement): void;
    stopProcessVideo(): void;
    dispose(): void;
    getProjectionMatrix(): number[];
}
export class a {
    compileImageTargets(images: (HTMLImageElement | HTMLCanvasElement)[], onProgress: (percent: number) => void): Promise<unknown>;
    exportData(): Uint8Array;
}
