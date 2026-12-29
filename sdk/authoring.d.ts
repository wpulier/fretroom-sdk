import { type Shape } from './chart.js';
import { type Kind } from './music.js';
import type { Action, Cue, Finger, GuitarState } from './program.js';
export type LessonNote = {
    /** Explicit harmonic degree, checked against the sounding pitch. */
    role?: string;
    pitch?: string | number;
    string?: number;
    /** Count from the capo. Zero is open. */
    fret?: number;
    finger?: Finger;
    player?: Action['player'];
    technique?: 'pluck' | 'hammer' | 'pull' | 'dead' | 'harmonic';
    bend?: number;
    slideTo?: number;
    vibrato?: boolean;
    duration?: number;
    velocity?: number;
    location?: {
        line: number;
        column: number;
        length: number;
    };
};
export type LessonEvent = {
    id?: string;
    root?: string;
    at?: number;
    duration?: number;
    notes?: (LessonNote | string | number)[];
    rest?: boolean;
    mute?: boolean;
    chord?: string;
    frets?: Shape;
    stroke?: 'down' | 'up';
    spreadMs?: number;
    velocity?: number;
};
export type Timing = {
    bpm?: number;
    /** Denominator of one beat. Defaults to the meter denominator or 4. */
    beatUnit?: 1 | 2 | 4 | 8 | 16;
    subdivision?: 'whole' | 'half' | 'quarter' | 'eighth' | 'sixteenth' | number;
    timebase?: 'beats' | 'ms';
    /** Explicit onsets in the selected timebase. */
    onsets?: number[];
};
type Options = Timing & {
    instrument?: Kind;
    tuning?: readonly number[];
    capo?: number;
    position?: number;
    style?: 'pick' | 'fingerstyle' | 'hybrid';
    correct?: boolean;
    root?: string;
    meter?: [number, number];
};
export type Passage = Options & ({
    kind: 'note';
    note: LessonNote | string | number;
} | {
    kind: 'notes';
    notes: (LessonNote | string | number)[];
} | {
    kind: 'events' | 'tab';
    events: LessonEvent[];
} | {
    kind: 'chord';
    chord: string;
    frets?: Shape;
    stroke?: 'down' | 'up';
} | {
    kind: 'progression';
    chords: string[];
    beatsPerChord?: number;
    pattern?: 'down-on-beats' | 'alternate' | 'once';
} | {
    kind: 'scale';
    root: string;
    family?: string;
    intervals?: number[];
    octaves?: number;
    direction?: 'up' | 'down' | 'both';
    pins?: Record<number, LessonNote>;
} | {
    kind: 'textTab';
    text: string;
}
/** A chord sheet. Each symbol lasts a bar unless a length is written. */
 | {
    kind: 'sheet';
    text: string;
});
export type MusicInput = Passage | (Options & {
    kind: 'song';
    sections: {
        id?: string;
        name: string;
        music: Passage;
        repeat?: number;
        /** One-based repetition, then source event ID. */
        variations?: Record<number, Record<string, LessonEvent>>;
    }[];
});
export type MusicIssue = {
    code: string;
    message: string;
    eventId?: string;
    location?: LessonNote['location'];
    original?: unknown;
    suggestion?: LessonNote;
    applied: boolean;
};
export type ResolvedNote = LessonNote & {
    string: number;
    fret: number;
    midi: number;
    role: string;
};
export type ResolvedEvent = {
    id: string;
    sourceId: string;
    at: number;
    duration: number;
    beatMs: number;
    /** One-based onset in accumulated song beats. */
    beat: number;
    generated: boolean;
    input: LessonEvent;
    notes: ResolvedNote[];
    instrument: Kind;
    tuning: readonly number[];
    capo: number;
    root: string;
    /** Earliest applicable change for an unkeyed attack, in milliseconds. */
    inferFrom?: number;
    section?: string;
    position?: number;
    style?: Options['style'];
    correct?: boolean;
};
export type Arrangement = {
    version: 1;
    source: MusicInput;
    events: ResolvedEvent[];
    cues: Cue[];
    duration: number;
    map: ResolvedNote[];
    issues: MusicIssue[];
};
export type MusicResult = {
    ok: true;
    arrangement: Arrangement;
    issues: MusicIssue[];
} | {
    ok: false;
    issues: MusicIssue[];
};
/** Every chord that can be asked for by name, and the plain ones over another bass. */
export declare function chordNames(): string[];
/** Text TAB uses columns for order and simultaneous notes, never for duration. */
export declare function parseTextTab(text: string, tuning?: readonly number[]): LessonEvent[];
export declare function explicitPassage(p: Passage, parent?: Options): Passage;
type Pending = Omit<Arrangement, 'cues'>;
export declare const buildArrangement: (data: Pending) => Arrangement;
/** The same in steps, one for every grip that has to be tried on the hand. */
export declare function arranging(data: Pending): Generator<void, Arrangement>;
export declare function musicFailure(error: unknown): MusicResult;
/** Pure authoring entry. No renderer, audio context or network is needed. */
export declare function resolveMusic(input: MusicInput, defaults?: Options): MusicResult;
export declare function mapMarkers(a: Arrangement, labels: GuitarState['labels'], octaves?: boolean, spelling?: GuitarState['spelling']): {
    string: number;
    fret: number;
    text: string;
    ghost: boolean;
    hideOnNote: boolean;
    layer: string;
}[];
export {};
