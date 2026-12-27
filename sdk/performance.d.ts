import { type Contact } from './touch.js';
import type { Kind, Point, Spec } from './music.js';
import type { Finger } from './program.js';
export declare const digits: readonly ['thumb', 'index', 'middle', 'ring', 'pinky'];
export declare function pluckPlace(kind: Kind, player: Digit | 'pick' | undefined, center: number | undefined, hybrid: boolean | undefined, crowded?: boolean, string?: number): number;
export declare const slant: (below: number) => number;
export declare const inStrum: ({ sweep, direction }: Stroke) => number;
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
    /** Share of the usual draw, where the next string is drawn toward this one at the
        same time. It never changes the sound. */
    room?: number;
    /** Another finger lands on the string beside this one at the same time. */
    crowded?: boolean;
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
    /** How long one picture lasts, in milliseconds of the score. A ringing string
        sweeps through its whole swing in that time. 0 or absent freezes it. */
    shutter?: number;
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
    /** The grips the palm is moving between, planned ahead by the score.
        Weights add up to one. Without a plan, the notes decide. */
    palm?: Hold[];
    /** The same grips with the weight they have for the arm, which goes at its own pace.
        Without it the arm keeps step with the hand, and with an empty one the elbow hangs
        where the place of the wrist puts it. */
    arm?: Hold[];
    /** Fingers on their way to a hammer-on or away from a pull-off, and in a line of single
        notes the ones `kept` on their strings after the next note has come. */
    legato?: Helping[];
    /** How far behind the wire a finger stands, in millimetres, by
        'string:fret:finger'. The score keeps it the same for as long as the finger
        keeps its note. Without it, only the present grip decides. */
    places?: Record<string, number>;
};
export type Helping = {
    string: number;
    fret: number;
    finger: Finger;
    amount: number;
    kept?: boolean;
};
export type Hold = {
    motions: Motion[];
    fingers: Record<number, Finger>;
    /** Strings left to ring open, which the fingers arch over. */
    open?: number[];
    weight: number;
    /** 0 with the hand under the neck, 1 with it over the body. */
    over?: number;
    /** In a line of single notes, where the hand lies along the neck. */
    along?: number;
    /** Notes from before that fingers still hold as this one lands. */
    kept?: Omit<Helping, 'amount'>[];
    /** The grips in the same position, in order, and which of them this one is. */
    among?: Pick<Hold, 'motions' | 'fingers' | 'open' | 'along' | 'kept'>[];
    turn?: number;
};
export declare const isPlayer: (p: unknown) => boolean;
export declare function validateControl(key: 'physics' | 'rig', value: unknown): void;
export declare function tweenControl<T>(a: T, b: T, t: number): T;
export declare const clamp: (x: number) => number;
export declare function mix(a: Point, b: Point, t: number): Point;
export declare const smooth: (x: number) => number;
export declare function crown(spec: Spec, s: number, f: number): Point;
export declare function offsetForBend(spec: Spec, s: number, f: number, bend: number, physics?: Physics, capo?: number): number;
type Swing = [from: number, to: number];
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
    /** Where it swings from while a finger still holds it at a higher fret. */
    stop?: Point;
    saddle: Point;
    pick: Point;
    /** Equilibrium crossing under the blade before transverse displacement. */
    pickRest: Point;
    /** How much nearer to the bridge than a single note a strum takes it, in millimetres. */
    nearer?: number;
    pickRatio: number;
    radius: number;
    points: Point[];
    /** Sideways travel of every point during one picture, from where it is now. */
    swing?: Swing[];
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
export declare const single: ({ pickRest, saddle, nearer }: StringPose) => Point;
export declare function releaseOffset(st: Stroke, row: StringPose, physics?: Physics, depth?: number, preparing?: boolean): number;
/** Where fingers that share a fret stand behind its wire, in millimetres, from
 * their places across the neck. Fingertips are wider than the gap between two
 * strings, so they line up along it: the first finger furthest back, the last one
 * near the wire. They share the way between them, so the first need not go deep
 * into the fret. A hand turned toward the body gains room for fingers that run
 * from the bass to the treble. Where the fret is too short, they all move closer. */
export declare function standing(across: number[], space: number): number[];
/** A string under one finger that presses it, at rest. */
export declare const pressedBy: ({ spec, capo, places }: Playing, { string, fret, finger }: Omit<Helping, 'amount'>, saddles?: Point[]) => StringPose;
export declare function stringsAt(o: Playing, saddles?: Point[]): StringPose[];
export {};
