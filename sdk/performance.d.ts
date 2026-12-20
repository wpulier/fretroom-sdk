import type { Point, Spec } from './music.js';
import type { Finger } from './program.js';
export declare const digits: readonly ['thumb', 'index', 'middle', 'ring', 'pinky'];
export type Digit = (typeof digits)[number];
export type DigitPose = {
    target?: Point;
    offset?: Point;
    curl?: Point;
    spread?: number;
    twist?: number;
    lift?: number;
    pressure?: number;
    joints?: [Point, Point, Point, Point];
};
export type HandPose = {
    origin?: Point;
    offset?: Point;
    rotation?: Point;
    wrist?: Point;
    arm?: Point;
    fingers?: Partial<Record<Digit, DigitPose>>;
};
export type RigControls = {
    brace?: boolean;
    fret?: HandPose;
    pick?: HandPose;
    skin?: string;
    opacity?: number;
    plectrum?: {
        target?: Point;
        offset?: Point;
        rotation?: Point;
        depth?: number;
        distance?: number;
        travel?: number;
        player?: Digit | 'pick';
    };
};
export type StringSettings = {
    compliance?: number;
    damping?: number;
    dispersion?: number;
    polarization?: number;
    direction?: -1 | 1;
    amplitude?: number;
};
export type Physics = {
    strings?: Record<number, StringSettings>;
    timeScale?: number;
    gain?: number;
};
export type Stroke = {
    string: number;
    age: number;
    type?: string;
    velocity?: number;
    direction?: 'up' | 'down';
    player?: Digit | 'pick';
    cycles?: number;
    ended?: boolean;
    hold?: {
        fret: number;
        finger: Finger;
    };
};
export type Motion = {
    s: number;
    fret: number;
    bend: number;
    hz?: number;
};
export type Playing = {
    spec: Spec;
    motions?: Motion[];
    fingers?: Record<number, Finger>;
    strokes?: Stroke[];
    capo?: number;
    rig?: RigControls;
    physics?: Physics;
    tuning?: number[];
    transition?: {
        motions: Motion[];
        fingers: Record<number, Finger>;
        amount: number;
        previous: boolean;
    };
};
export declare const isPlayer: (p: unknown) => boolean;
export declare function validateControl(key: 'physics' | 'rig', value: unknown): void;
export declare function tweenControl<T>(a: T, b: T, t: number): T;
export declare const clamp: (x: number) => number;
export declare function mix(a: Point, b: Point, t: number): Point;
export declare const smooth: (x: number) => number;
export declare function crown(spec: Spec, s: number, f: number): Point;
export declare function offsetForBend(spec: Spec, s: number, f: number, bend: number, physics?: Physics, capo?: number): number;
export type StringPose = {
    string: number;
    fret: number;
    hz: number;
    offset: number;
    pressure: number;
    finger?: Digit;
    nut: Point;
    pad: Point;
    wire: Point;
    saddle: Point;
    pick: Point;
    pickRatio: number;
    radius: number;
    points: Point[];
};
export type HandReport = {
    origin: Point;
    wrist: Point;
    arm: Point;
    fingers: Record<Digit, [Point, Point, Point, Point]>;
};
export type PerformanceFrame = {
    strings: StringPose[];
    fret?: HandReport;
    pick?: HandReport;
    plectrum?: Point;
};
export declare function stringsAt(o: Playing, saddles?: Point[]): StringPose[];
