import type { Kind, Spec } from './music.js';
import type { Finger } from './program.js';
import type { Shape } from './chart.js';
export type FingeringStep = {
    frets: Shape;
    fingers?: Readonly<Record<number, Finger>>;
    capo?: number;
    /** Validate against this guitar's string paths, radii and fret positions. */
    instrument?: Kind;
    /** Reject a position if no grip clears the guitar body, heel and headstock. */
    requireBodyClearance?: boolean;
};
type Point = {
    string: number;
    fret: number;
    d: number;
};
export type Grip = {
    fingers: Record<number, Finger>;
    pads: Point[];
    position: number;
    score: number;
    cost: number;
    assessed?: boolean;
    parent: number;
};
export declare const models: Record<Kind, Spec>;
export declare function candidates({ frets, fingers, capo }: FingeringStep, spec: Spec): Grip[];
export declare const issues: string[];
/** Tries a grip on the hand: what is wrong with it, or nothing. */
export declare function tryGrip(step: FingeringStep, grip: Grip, spec: Spec): string;
export declare const keyOf: (step: FingeringStep, { pads }: Grip) => string;
/** The grips that had to be tried so far, as they did not come with the SDK. */
export declare const trials: (spec: Spec) => Map<any, any>;
/** Choose a path across a phrase. Six frets go low to high. The returned
 * maps use conventional string numbers. Validate the winning path against
 * the rig and re-plan if any candidate fails. */
export declare const planFingerings: (steps: readonly FingeringStep[]) => Record<number, Finger>[];
/** The same, with a pause before every grip that is tried on the hand. */
export declare function fingering(steps: readonly FingeringStep[]): Generator<void, Record<number, Finger>[]>;
export {};
