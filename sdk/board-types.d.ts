import type { Playing, Motion } from './performance.js';
import type { Spec, Spot, Point } from './music.js';
import type { Finger } from './program.js';
export type Style = {
    hidden?: boolean;
    ghost?: boolean;
    tint?: string;
    gloss?: number;
    lit?: boolean;
    value?: number;
};
export type Edits = Record<string, Style>;
export type { Motion } from './performance.js';
/** What a picture of a guitar can leave out. Hands and labels have settings of their own. */
export type Layer = 'strings' | 'frets' | 'guitar';
export type FrameOptions = Playing & {
    spec: Spec;
    view: number;
    range: [number, number];
    horizontal: boolean;
    relative: boolean;
    notes: Spot[];
    zoom?: number;
    roll?: number;
    orbit?: [number, number];
    target?: Point;
    edits?: Edits;
    solo?: string;
    without?: Layer[];
    motion?: Motion;
    motions?: Motion[];
    light?: number;
    hands?: 'fret' | 'pick' | 'both' | 'off';
    fingers?: Record<number, Finger>;
    capo?: number;
    whole?: boolean;
    detailed?: boolean;
    inspection?: boolean;
    ref?: string;
    gallery?: {
        span: number;
        roll: number;
        light?: number;
    };
};
