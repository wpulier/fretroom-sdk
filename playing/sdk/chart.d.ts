import { type Sheet, type Spot } from './music.js';
export type { Sheet, Spot, Kind, Point, Frame, Part } from './music.js';
export type Position = {
    root: string | number;
    fret?: never;
} | {
    fret: number;
    root?: never;
};
export type Shape = readonly (number | null)[];
export type Cell = {
    index: number;
    row: number;
    column: number;
    quality: string;
    root: number;
    rootString: number;
    title: string;
    tonic: string;
    fret: number;
    range: [number, number];
    notes: Spot[];
    frets: Shape;
    /** Physical tuning used to place an adapted voicing. Omitted for standard. */
    tuning?: readonly number[];
};
export declare function pitchClass(input: string | number): number;
export declare function resolvePosition(position: Position): {
    readonly fret: number;
    readonly root?: undefined;
} | {
    readonly fret?: undefined;
    readonly root: number;
};
export declare function checkShape(frets: Shape, limit: number): void;
/** Validate once and index the chart by its own dimensions. Every position
 * must fit the shortest supported neck. No UI or renderer dependency. */
export declare function compileSheet(input: Sheet, maxFret?: number): {
    width: number;
    count: number;
    cell: (index: number, position: Position) => Cell;
    chord: (root: string | number, quality: string, rootString?: number) => Cell;
    cells: (position: Position) => Cell[];
    definition: () => Sheet;
};
export type Chart = ReturnType<typeof compileSheet>;
export declare function tonicName(root: number | string): string;
export declare function checkSetup(open: readonly number[], capo: number): void;
/** Keep concert pitch and string identity. Shift the entire voicing by octaves if necessary. */
export declare function adaptCell(cell: Cell, open?: readonly number[], capo?: number, maxFret?: number): Cell;
