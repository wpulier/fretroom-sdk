import { type Stroke, type Playing } from './performance.js';
import { type Cue, type GuitarState } from './program.js';
import type { Kind, Spec } from './music.js';
import type { Sound } from './sound.js';
export type Attack = {
    s: number;
    f: number;
    at: number;
    end: number;
    kind: Kind;
    velocity: number;
    missed?: boolean;
    release?: Stroke['release'];
    room?: number;
    crowded?: boolean;
    sweep?: Stroke['sweep'];
    type: string;
    recording?: number;
    speed?: number;
    skip: number;
    direction?: Stroke['direction'];
    hybrid?: boolean;
    player?: Stroke['player'];
    hold?: Stroke['hold'];
};
export type ClockState = {
    time: number;
    speed: number;
    loop: false | [number, number];
    playing: boolean;
    /** True only while a progressive player is waiting for audio. */
    buffering?: boolean;
    caption: string;
};
export interface Program {
    readonly duration: number;
    seek(ms: number): void;
    /** Resolves after startup. Use onEnd for a natural finish. */
    play(startMs?: number): Promise<void>;
    /** Subscribe to natural, non-looping finishes of this player. Returns an unsubscribe function. */
    onEnd(handler: () => void): () => void;
    pause(): void;
    speed(value: number): void;
    loop(value: boolean | [number, number]): void;
    snapshot(): ClockState;
    restore(state: ClockState): void;
    follow(media: HTMLMediaElement, offsetMs?: number): () => void;
}
type Probe = (o: Playing, voices: Attack[]) => boolean[];
/** Works out a take in one go. */
export declare const score: (...args: Parameters<typeof scoring>) => {
    sample: (ms: number) => GuitarState;
    lead(at: number): number;
    gestures: (time: number, loop?: ClockState['loop']) => Pick<Playing, 'strokes' | 'transition' | 'damping' | 'palm' | 'arm' | 'legato' | 'places'>;
    tail: number;
    /** When a string that is let go for the next grip falls silent. The hand
     * leaves early to be there in time, but the note is written to last. It rings
     * until the next grip sounds, or for a moment if the way there is long. */
    releaseAt(s: number, from: number, to: number): number | undefined;
    duration: number;
    voices: Attack[];
    caption: (ms: number) => string;
};
/** The same in steps. A song has hundreds of hands to pose, each a few milliseconds. */
export declare function scoring(base: GuitarState, cues: readonly Cue[], specs: Record<Kind, Spec>, probe?: Probe, reuseDynamics?: boolean): Generator<void, {
    sample: (ms: number) => GuitarState;
    lead(at: number): number;
    gestures: (time: number, loop?: ClockState['loop']) => Pick<Playing, 'strokes' | 'transition' | 'damping' | 'palm' | 'arm' | 'legato' | 'places'>;
    tail: number;
    /** When a string that is let go for the next grip falls silent. The hand
     * leaves early to be there in time, but the note is written to last. It rings
     * until the next grip sounds, or for a moment if the way there is long. */
    releaseAt(s: number, from: number, to: number): number | undefined;
    duration: number;
    voices: Attack[];
    caption: (ms: number) => string;
}, any>;
export type Score = ReturnType<typeof score>;
export interface MutableProgram extends Program {
    redraw(): void;
    resumeLoop(from: number, to: number, at: number, rate: number): Promise<void>;
    loopBuffer?: (from: number, to: number, speed: number) => Promise<AudioBuffer>;
    replace(next: Score, boundary: number): void;
    cursor(): number;
    /** Counts the changes of transport that call off an edit. */
    readonly generation: number;
    /** The clock stands until a late sound is there. */
    readonly held: boolean;
}
export declare function scheduleAudio(bank: Sound, seq: Score, from: number, to: number, when: number, speed: number, loop?: ClockState['loop'], windowStart?: number, windowEnd?: number): void;
export declare function transport(seq: Score, host: {
    sound?: Sound;
    progressive?: boolean;
    owns?(): boolean;
    claim(cancel: () => void): void;
    guard(): void;
    /** Settles when the picture is whole. Playing waits for it. */
    ready?(): Promise<void> | undefined;
    render(state: GuitarState, clock: ClockState, playing: Attack[], hits: Attack[]): void;
}): MutableProgram;
export {};
