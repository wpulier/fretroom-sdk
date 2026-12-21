import { type Contact } from './touch.js';
import type { Point, Spec } from './music.js';
import type { Finger } from './program.js';
export declare const digits: readonly ['thumb', 'index', 'middle', 'ring', 'pinky'];
export type Digit = (typeof digits)[number];
export type DigitPose = {
    target?: Point;
    offset?: Point;
    /** Preferred joint-to-tip direction for a free stroke, in guitar axes. */
    approach?: Point;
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
export type BodyControls = {
    /** Midpoint between the shoulders in local millimetres. */
    origin?: Point;
    visible?: boolean;
    /** Amount of shoulder motion coupled to the hands. Defaults to zero. */
    follow?: number;
    /** Fraction of gravity balanced by muscle support, from 0 to 1. */
    support?: number;
    /** Arm mass as a scale of the reference limb, from 0.5 to 2. */
    mass?: number;
    shoulderWidth?: number;
    upperArm?: number;
    forearm?: number;
};
export type RigControls = {
    body?: BodyControls;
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
        /** Flatpick posture, 0 for tucked and 1 for extended free fingers. */
        openness?: number;
        /** Maintain a held pick across a passage, including solo finger attacks. */
        hybrid?: boolean;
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
    /** Gravity relative to Earth, and the arm's inertial response (0–2). */
    gravity?: number;
    inertia?: number;
    /** Accelerate downstrokes and brake upstrokes. 0 preserves exact spacing. */
    sweep?: number;
    /** Wet fraction of the short string reflection and body resonance. */
    resonance?: number;
    strings?: Record<number, StringSettings>;
    timeScale?: number;
    gain?: number;
};
export type Stroke = {
    string: number;
    age: number;
    release?: ReturnType<typeof import('./touch.js').fingerRelease>;
    /** Time from the first string and total duration of one strum, in milliseconds. */
    sweep?: {
        offset: number;
        duration: number;
        count: number;
    };
    type?: string;
    velocity?: number;
    direction?: 'up' | 'down';
    player?: Digit | 'pick';
    hybrid?: boolean;
    speed?: number;
    cycles?: number;
    /** Same-digit continuation, measured at authoring time, independent of playback rate. */
    following?: {
        gap: number;
        string: number;
        pinch: boolean;
        brush: boolean;
    };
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
    /** Silent planting of the fingers. Never excites a wire or schedules audio. */
    damping?: Stroke[];
    capo?: number;
    rig?: RigControls;
    physics?: Physics;
    tuning?: number[];
    transition?: {
        motions: Motion[];
        fingers: Record<number, Finger>;
        amount: number;
        previous: boolean;
        duration?: number;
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
    contact: Contact;
    /** Tissue indentation in millimetres. */
    compression: number;
    finger?: Digit;
    nut: Point;
    pad: Point;
    wire: Point;
    saddle: Point;
    pick: Point;
    /** Equilibrium crossing under the blade before transverse displacement. */
    pickRest: Point;
    pickRatio: number;
    radius: number;
    points: Point[];
};
export type HandReport = {
    shoulder: Point;
    elbow: Point;
    reachError: number;
    /** Approximate static shoulder support torque in N·m. */
    supportTorque: number;
    origin: Point;
    wrist: Point;
    arm: Point;
    fingers: Record<Digit, [Point, Point, Point, Point]>;
};
export type PerformanceFrame = {
    strings: StringPose[];
    fret?: HandReport;
    pick?: HandReport;
    blade?: {
        normal: Point;
        tipDirection: Point;
        grip: Point;
    };
    plectrum?: Point;
};
export declare function loadTime(st: Stroke): number;
export declare function releaseOffset(st: Stroke, row: StringPose, physics?: Physics, depth?: number, preparing?: boolean): number;
export declare function stringsAt(o: Playing, saddles?: Point[]): StringPose[];
