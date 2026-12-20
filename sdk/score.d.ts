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
    type: string;
    skip: number;
    direction?: Stroke['direction'];
    player?: Stroke['player'];
    hold?: Stroke['hold'];
};
export type ClockState = {
    time: number;
    speed: number;
    loop: false | [number, number];
    playing: boolean;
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
export declare function score(base: GuitarState, cues: readonly Cue[], specs: Record<Kind, Spec>): {
    sample: (ms: number) => GuitarState;
    gestures: (time: number) => Pick<Playing, 'strokes' | 'transition'>;
    duration: number;
    voices: Attack[];
    caption: (ms: number) => string;
};
type Score = ReturnType<typeof score>;
export declare function scheduleAudio(bank: Sound, seq: Score, from: number, to: number, when: number, speed: number): void;
export declare function transport(seq: Score, host: {
    sound?: Sound;
    claim(cancel: () => void): void;
    guard(): void;
    render(state: GuitarState, clock: ClockState, playing: Attack[], hits: Attack[]): void;
}): Program;
export {};
