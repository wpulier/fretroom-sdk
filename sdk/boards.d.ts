import type { FrameOptions } from './board-types.js';
import type { Kind, Spec, Point, Exercise, Spot } from './music.js';
import type { Configuration } from './guitar.js';
export type { FrameOptions, Edits } from './board-types.js';
export type { Spec, Exercise, Spot } from './music.js';
export type BoardConfig = Pick<Configuration, 'renderer' | 'assets'> & {
    onGraphicsError?: (error: unknown) => void;
    onAudioError?: () => void;
    /** Use temporal antialiasing on live 3D draws. Cached stills use supersampling. */
    temporal?: boolean;
    /** @deprecated Reserved. Packaged model textures are selected automatically. */
    compressed?: boolean;
};
export interface Projection {
    project(point: Point, width: number, height: number): number[];
    pick(x: number, y: number): string | undefined;
}
/** Compute a camera without rendering, for custom HTML or SVG overlays. */
export declare function boardFrame(options: FrameOptions, width: number, height: number): Projection;
export declare function project(view: Projection, point: Point, width: number, height: number): number[];
/** Many canvases share one graphics context, instrument library and audio clock.
 * Note scheduling uses audio-clock seconds. Stroke ages are milliseconds. */
export declare function createBoards(config?: BoardConfig): Promise<{
    readonly backend: string;
    specs: Record<Kind, Spec>;
    audio: {
        readonly enabled: boolean;
        readonly now: number;
        readonly log: {
            s: number;
            f: number;
            start: number;
            view: number;
            kind: Kind;
        }[];
        readonly live: {
            s: number;
            f: number;
            view: number;
            start: number;
        }[];
        prepare: (k: Kind, notes: Spot[]) => Promise<void[]>;
        load: (k: Kind, s: number, f: number) => Promise<void[]>;
        swap: (kind: Kind) => Promise<void>;
        stop: () => void;
        mute: (s: number) => void;
        cancelPending(): void;
        strokes: (view: number) => {
            string: number;
            age: number;
        }[];
        technique: (kind: Kind, exercise: Exercise, time: number) => void;
        pluck: (kind: Kind, s: number, f: number, view: number, cents?: number) => void;
        note(kind: Kind, s: number, f: number, view: number, when?: number, offset?: number, cents?: number): void;
        retune(view: number, cents: (string: number) => number): void;
    };
    prepareQuality: (kind: Kind) => Promise<void>;
    draw(canvas: HTMLCanvasElement, options: FrameOptions, cache?: boolean): Projection | undefined;
    visibleParts: () => string[];
    fallback: (error?: unknown) => void;
    destroy(): void;
}>;
export type Boards = Awaited<ReturnType<typeof createBoards>>;
