export type Kind = 'acoustic' | 'electric';
export type Spot = {
    s: number;
    f: number;
    role: string;
};
export type Point = [number, number, number];
export type Frame = {
    label: Point;
    contact: Point;
    along: Point;
    normal: Point;
    cross: Point;
    pick: Point;
    finger: Point | null;
};
export type Part = {
    pivot: Point;
    material: string;
    axis?: Point;
    limits?: number[];
    unit?: string;
    dependencies?: string[];
};
export type Spec = {
    id: Kind;
    frets: number;
    scale: number;
    width: [number, number];
    radius?: number;
    crown?: number;
    joint?: number;
    tuning: number[];
    paths: {
        nut: Point;
        saddle: Point;
        radius: number;
        string: number;
    }[];
    frames: Record<string, Frame>;
    parts: Record<string, Part>;
    capabilities: string[];
};
export type Cue = {
    type: 'bend' | 'slide';
    duration: number;
    start: number;
    peak: number;
    release: number;
    end: number;
    zoom: number;
    caption: string;
};
type Lesson = {
    title: string;
    version: number;
    requires: string[];
};
export type Exercise = Lesson & {
    mode: 'target';
    sharps?: boolean;
    string: number;
    from: number;
    answer: number;
    targets: number[];
    camera: [number, number];
    prompt: string;
    retry: string;
    cues: Cue[];
    locks: string[];
};
export type Sheet = Lesson & {
    mode: 'comparison';
    columns: string[];
    rows: number[];
    changes: string[];
    offsets: (number | null)[][][];
    roles: Record<string, string>;
};
export declare const tuning: readonly number[];
export declare const names: readonly string[];
export declare function pitch(s: number, f: number): number;
export declare function name(n: number): string;
/** A chord degree determines the letter. The sounding pitch determines its accidental. */
export declare function spell(midi: number, tonic: string, role: string, preference?: 'degree' | 'sharp' | 'flat'): string;
export declare function distance(scale: number, n: number): number;
export declare function rootAt(row: number, key: number): number;
export declare function voicing(sheet: Sheet, row: number, col: number, R: number): {
    s: number;
    f: number;
    role: string;
}[];
export declare function checkLesson(l: Sheet | Exercise, spec: Spec): void;
export declare function cueState(l: Exercise, time: number): {
    i: number;
    c: Cue;
    time: number;
    semis: number;
    fret: number;
    bend: number;
    zoom: number;
};
export declare function crossed(a: number, b: number, positions: number[]): number[];
export {};
