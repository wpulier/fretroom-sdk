export { resolveMusic, parseTextTab, type MusicInput, type Arrangement, type MusicResult, } from './authoring.js';
import * as T from 'three/webgpu';
import { type Patch, type Cue, type GuitarState } from './program.js';
import { type PerformanceFrame, type Digit, type DigitPose } from './performance.js';
import type { Kind } from './music.js';
export { excitation, planPicking, type PickingGroup, voiceTone, sweepAt, type Contact, type Excitation, } from './touch.js';
export { planFingerings, type FingeringStep } from './fingering.js';
export { softShadow } from './soft-shadow.js';
export type InstrumentOptions = {
    model: Kind;
    assets?: string;
    initial?: Patch;
    /** Opt in to GPU presentation. Call afterRender after each host render. */
    gpuHands?: boolean;
};
export type PerformanceAudio = {
    /** Schedule an immutable score window. Audio time in seconds, score in ms. */
    schedule(when: number, from?: number, to?: number, speed?: number): void;
    stop(): void;
    destroy(): void;
};
export type Instrument = {
    prepareAudio(context: AudioContext | OfflineAudioContext, destination?: AudioNode): Promise<PerformanceAudio>;
    afterRender(renderer: T.WebGPURenderer): void;
    readonly root: T.Group;
    readonly duration: number;
    readonly time: number;
    set(patch: Patch): void;
    program(cues: readonly Cue[]): void;
    /** Pose one moment. `shutter` is how many milliseconds the picture lasts: a
        ringing string blurs over that time. Leave it out for a sharp still. */
    updateAt(timeMs: number, options?: {
        shutter?: number;
    }): PerformanceFrame;
    snapshot(): GuitarState;
    prepareQuality(): Promise<void>;
    part(id: string): T.Object3D | undefined;
    contact(string: number): T.Object3D;
    anchor(string: number, fret: number): T.Vector3;
    pose(hand: 'fret' | 'pick', digit: Digit, override: DigitPose): void;
    release(hand: 'fret' | 'pick', digit: Digit, durationMs?: number): void;
    destroy(): void;
};
/** Units are local millimetres. The host owns the scene, camera and time. */
export declare function createInstrument({ model, assets, initial: patch, gpuHands, }: InstrumentOptions): Promise<Instrument>;
