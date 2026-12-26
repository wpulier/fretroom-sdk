import { type Excitation } from './touch.js';
import { type Exercise, type Spot, type Kind } from './music.js';
type Sample = {
    file: string;
    midi: number;
    sourceMidi: number;
    cents: number;
    /** Seconds of hand noise in the file before the string is struck. */
    lead?: number;
};
type Voice = {
    bus: GainNode;
    gain: GainNode;
    node: AudioBufferSourceNode;
    s: number;
    f: number;
    start: number;
    view: number;
    onset: number;
    bias: number;
};
export declare class Sound {
    index: Record<string, Sample>;
    failure: () => void;
    private assets;
    ctx: AudioContext | OfflineAudioContext;
    bank: Map<string, AudioBuffer>;
    pending: Map<string, Promise<void>>;
    live: Voice[];
    log: {
        s: number;
        f: number;
        start: number;
        view: number;
        kind: Kind;
    }[];
    invalid: number;
    attach(context: AudioContext | OfflineAudioContext, destination: AudioNode): void;
    private room?;
    /** An electric guitar alone is as dry as a wire. Its amplifier stands in a small
     * room, which also carries the end of one note over to the next. */
    private space;
    private sustain;
    private extended;
    output?: GainNode;
    filter?: BiquadFilterNode;
    mix(level: number, cutoff: number): void;
    constructor(index: Record<string, Sample>, failure: () => void, assets?: string);
    get now(): number;
    unlock(): void;
    sample(k: Kind, s: number, f: number): Sample;
    private downloads;
    private download;
    warm(k: Kind, s: number, f: number): void;
    load(k: Kind, s: number, f: number): Promise<void>;
    prepare(k: Kind, notes: Spot[]): Promise<void[]>;
    cut(v: Voice, at?: number, seconds?: number): void;
    /** Let a voice die away from `at`. Nothing on a guitar stops like a switch. */
    damp(v: Voice, at: number, seconds: number): void;
    private covered;
    cover(s: number, on: boolean): void;
    stop(): void;
    interrupt(): void;
    mute(s: number): void;
    note(k: Kind, s: number, f: number, view: number, when?: number, offset?: number, detune?: number, velocity?: number, scheduled?: boolean, technique?: string, hold?: number, input?: Excitation): {
        node: AudioBufferSourceNode;
        bus: GainNode;
        gain: GainNode;
        s: number;
        f: number;
        start: number;
        onset: number;
        view: number;
        bias: number;
    } | undefined;
    pluck(k: Kind, s: number, f: number, view: number, cents?: number): void;
    swap(k: Kind): Promise<void>;
    technique(k: Kind, l: Exercise, t: number): void;
    strokes(view: number): {
        string: number;
        age: number;
    }[];
}
export {};
