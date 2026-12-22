export declare class Gradient {
    el: HTMLCanvasElement | null;
    /** Accepts a CSS selector or the canvas element itself, and optionally the four palette colours (hex). */
    initGradient(target: string | HTMLCanvasElement, colors?: string[]): this;
    triggerBurst(): void;
    setTargetColors(hexes: string[]): void;
    applyColorsNow(): void;
    /** Steady flow speed for a live background; when set, bursts no longer stop the loop or dim it. */
    liveSpeed?: number;
    connect(): Promise<void>;
    disconnect(): void;
    play(): void;
    pause(): void;
}
