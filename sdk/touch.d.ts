import type { Action } from './program.js';
import type { Digit, Physics, RigControls } from './performance.js';
import type { Kind } from './music.js';
/** Local mechanical controls. A value of one is normal earth gravity. */
export type Contact = 'free' | 'hover' | 'touch' | 'pressed' | 'harmonic';
export type Excitation = {
    kind: Kind;
    string: number;
    fret: number;
    hz: number;
    velocity: number;
    technique?: string;
    direction?: 'down' | 'up';
    player?: Digit | 'pick';
    hybrid?: boolean;
    pressure?: number;
    contact?: Contact;
    distance?: number;
    depth?: number;
    damping?: number;
    resonance?: number;
    speed?: number;
};
export type PickingGroup = {
    strings: readonly number[];
    /** Force a single brush across the group. */
    direction?: 'up' | 'down';
    spread?: number;
    velocity?: number;
};
export declare function fingerDirection(player?: Excitation['player']): "down" | "up";
/** Assign one array of editable score actions per onset, preserving the
 * author's beat grid. String 6 is the bass. [] represents a rest. */
export declare function planPicking(groups: readonly (readonly number[] | PickingGroup)[], style?: 'fingerstyle' | 'pick' | 'hybrid'): Action[][];
export declare function attackDistance(kind: Kind, player?: Excitation['player'], center?: number, hybrid?: boolean): number;
export declare const minimumJerk: (t: number) => number;
export declare function sweepAt(index: number, count: number, spread: number, up: boolean, physics?: Physics): number;
export declare function padLoad(digit: Digit | undefined, rig?: RigControls): {
    pressure: number;
    contact: "free" | "hover" | "pressed" | "touch";
    compression: number;
    gap: number;
};
export declare function attackFactor(player?: Digit | 'pick', direction?: 'up' | 'down', speed?: number, depth?: number): number;
export declare function thumbRelease(kind: Kind, scale: number, fret: number, velocity: number, rig: RigControls): {
    displacement: number;
    energy: number;
    intensity: number;
    transfer: number;
};
export declare function fingerRelease(kind: Kind, scale: number, fret: number, velocity: number, rig: RigControls, digit: Digit): {
    displacement: number;
    energy: number;
    intensity: number;
    transfer: number;
};
export declare function excitation(e: Excitation): {
    amplitude: number;
    cutoff: number;
    attack: number;
    decay: number;
    edge: number;
};
/** How fast a string dies, as the time in seconds it takes to lose two thirds.
 * The next attack on the same string takes over at once. A finger that lets go
 * stays on the string for a moment, and a hand laid on open strings is softer
 * still. The last notes of a piece ring out. */
export declare const fades: {
    struck: number;
    lifted: number;
    laid: number;
    last: number;
};
/** Shape one dry voice in a host-owned AudioContext or OfflineAudioContext.
 * Connect the returned node to the host mix. No destination is opened here.
 */
export declare function voiceTone(source: AudioNode, e: Excitation, at: number): BiquadFilterNode;
