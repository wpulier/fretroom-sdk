import type { Kind } from './music.js';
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
/** Choose a path across a phrase. Six frets go low to high. The returned
 * maps use conventional string numbers. Validate the winning path against
 * the rig and re-plan if any candidate fails. */
export declare function planFingerings(steps: readonly FingeringStep[]): Record<number, Finger>[];
