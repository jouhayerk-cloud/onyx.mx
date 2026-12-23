export declare class Gradient {
    el: HTMLCanvasElement | null;
    /** Accepts a CSS selector or the canvas element itself, and optionally the four palette colours (hex). */
    initGradient(target: string | HTMLCanvasElement, colors?: string[]): this;
    /** Slowly moves the colours to `hexes` (null keeps them) and the canvas to `opacity`; `ms` 0 does it at once. */
    fadeTo(hexes: string[] | null, opacity: number, ms: number): void;
    /** Steady flow speed for a live background; without it the mesh rests between fades. */
    liveSpeed?: number;
    connect(): Promise<void>;
    disconnect(): void;
    play(): void;
    pause(): void;
}
