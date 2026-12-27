import { type Excitation } from './touch.js';
import { type RigControls, type Physics, type Digit } from './performance.js';
import { type Cell, type Shape } from './chart.js';
import { type Kind, type Spec, type Point } from './music.js';
export type Address = {
    string: number;
    fret: number;
};
export type Layer = {
    layer?: string;
    color?: string;
    ghost?: boolean;
};
export type Marker = Address & Layer & {
    text: string;
    follow?: boolean;
    hideOnNote?: boolean;
};
export type Callout = Layer & {
    part: string;
    text: string;
    offset?: Point;
};
export type Finger = 1 | 2 | 3 | 4 | 'T';
export type Action = {
    velocity?: number;
    duration?: number;
    player?: Digit | 'pick';
    /** Hold the pick with thumb and index while the outer fingers pluck. */
    hybrid?: boolean;
    direction?: 'up' | 'down';
} & ({
    type: 'pluck' | 'dead' | 'hammer' | 'pull' | 'harmonic';
    string: number;
} | {
    type: 'strum';
    spread?: number;
    strings?: number[];
} | {
    type: 'mute';
    string?: number;
});
export type Vibrato = {
    depth: number;
    hz: number;
};
export type Guide = Layer & {
    from: Address;
    to: Address;
    kind: 'barre' | 'arrow' | 'region' | 'path';
    color?: string;
};
export type Treatment = {
    hidden?: boolean;
    lit?: boolean;
    ghost?: boolean;
    tint?: string;
    gloss?: number;
    value?: number;
};
export type Camera = {
    /** Keep every active contact in range unless the caller requests a crop. */
    autoFit?: boolean;
    range: [number, number];
    horizontal: boolean;
    zoom: number;
    /** Bank of the view around its optical axis, in radians. */
    roll?: number;
    orbit: [number, number] | null;
    target: Point | null;
    light: number;
    whole: boolean;
};
export type GuitarState = {
    rig: RigControls;
    physics: Physics;
    instrument: Kind;
    frets: Shape;
    root: number;
    tonic: string;
    tuning: number[];
    capo: number;
    spelling: 'degree' | 'sharp' | 'flat';
    quality: 'study' | 'studio';
    fingers: Record<number, Finger>;
    hands: 'off' | 'fret' | 'pick' | 'both';
    /** Whose lamp and room the guitar stands in. 'auto' changes them when hands come in,
     * and 'player' keeps the player's, whoever is in the picture. */
    lighting: 'auto' | 'player';
    /** Labels are discs on the neck. Hands cover them on the 'board', or they shine
     * 'through'. 'flat' ones lie over the picture, as they do where there is no 3D. */
    labelStyle: 'through' | 'board' | 'flat';
    /** 'strings', 'frets', 'guitar', 'notes', 'markers', 'guides', 'callouts' or a name of
     * your own. The hands are in `hands` and the player is in `rig.body`. */
    hiddenLayers: string[];
    callouts: Callout[];
    vibrato: Record<number, Vibrato>;
    roles: Record<string, string>;
    labels: 'interval' | 'note' | 'none' | 'finger' | 'all';
    /** Whether the name of a note says its octave too, as in G3. */
    octaves: boolean;
    bends: Record<number, number>;
    slides: Record<number, number>;
    markers: Marker[];
    guides: Guide[];
    parts: Record<string, Treatment>;
    solo: string | null;
    camera: Camera;
};
export type Patch = Partial<Omit<GuitarState, 'camera' | 'root' | 'tuning'>> & {
    tuning?: readonly number[];
    root?: number | string;
    camera?: Partial<Camera>;
};
export type Cue = {
    ease?: 'linear' | 'smooth' | 'in' | 'out';
    at: number;
    set?: Patch;
    actions?: Action[];
    caption?: string;
};
export declare const initial: () => GuitarState;
export declare function fromCell(cell: Cell): Patch;
export declare function cellForTuning(cell: Cell, open: readonly number[]): Patch;
export declare function checkAddress(p: Address, spec: Spec): void;
export declare function patchState(state: GuitarState, patch: Patch, specs: Record<Kind, Spec>): GuitarState;
/** Convert tuning hardware and bend travel into pitch change in cents. */
export declare function tuningOffset(scale: number, parts: GuitarState['parts'], s: number, fret: number, bend?: number): number;
export declare function sounding(st: GuitarState, scale?: number): {
    s: number;
    f: number;
    role: string;
    note: string;
    midi: number;
    actual: number;
    cents: number;
    detune: number;
}[];
export declare function touchAt(st: GuitarState, s: number, velocity: number, technique: string, direction?: Action['direction'], player?: Action['player'], speed?: number, hybrid?: boolean): Excitation;
/** Sample immutable cumulative steps. All cues are validated before use.
 * Between cues, only continuous controls interpolate. Frets/labels step. */
export declare const timeline: (...args: Parameters<typeof timing>) => {
    duration: number;
    sample: (ms: number) => GuitarState;
    keys: {
        at: number;
        ease: "in" | "linear" | "out" | "smooth";
        state: GuitarState;
        actions: Action[];
        caption: string | undefined;
    }[];
};
/** The same in steps, one for every grip that has to be tried on the hand. */
export declare function timing(base: GuitarState, cues: readonly Cue[], specs: Record<Kind, Spec>): Generator<void, {
    duration: number;
    sample: (ms: number) => GuitarState;
    keys: {
        at: number;
        ease: "in" | "linear" | "out" | "smooth";
        state: GuitarState;
        actions: Action[];
        caption: string | undefined;
    }[];
}, any>;
