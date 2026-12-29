import { type Audition, type PrepareResult } from './live.js';
import { type MusicInput, type MusicResult } from './authoring.js';
export * from './session.js';
export { checkPerformance } from './live.js';
export { resolveMusic, parseTextTab } from './authoring.js';
export type { Arrangement, MusicInput, MusicResult, MusicIssue, LessonEvent, LessonNote, ResolvedNote, ResolvedEvent, Passage, Timing, } from './authoring.js';
export type { Audition, PrepareResult, RevisionRequest, Revision, MusicView, LessonPlayer, ChangeOptions, } from './live.js';
import { type PerformanceFrame } from './performance.js';
export type { Physics, StringSettings, Digit, DigitPose, HandPose, BodyControls, RigControls, StringPose, HandReport, PerformanceFrame, } from './performance.js';
export { createLesson, type Lesson, type Progress, type Question, type Step, } from './lesson.js';
import { type Program, type ClockState } from './score.js';
import { compileSheet, type Cell, type Kind, type Part } from './chart.js';
import { type Frame, type Point } from './music.js';
import { type Cue, type Address, type GuitarState, type Action, type Patch } from './program.js';
export { adaptCell, tonicName, compileSheet, pitchClass, resolvePosition, } from './chart.js';
export type { Program, ClockState } from './score.js';
export { spell, tuning } from './music.js';
export { fromCell, sounding } from './program.js';
export type { Cell, Chart, Shape, Position, Sheet, Kind, Frame, Part, Point, } from './chart.js';
export type { Action, Finger, Callout, Layer, Vibrato, Cue, Address, Camera, Marker, Guide, Patch, GuitarState, Treatment, } from './program.js';
export * from './boards.js';
export { excitation, planPicking, type PickingGroup, voiceTone, sweepAt, type Contact, type Excitation, } from './touch.js';
export { planFingerings, type FingeringStep } from './fingering.js';
export { tuningOffset } from './program.js';
export { name, names, distance, pitch, rootAt, checkLesson, cueState, crossed, } from './music.js';
export { createMidiInput, type MidiOptions } from './midi.js';
export declare const version = "3.15.4";
export type GuitarEvent = {
    type: 'time';
    clock: ClockState;
} | {
    type: 'position';
    string: number;
    fret: number;
    midi: number;
} | {
    type: 'change';
    state: GuitarState;
} | {
    type: 'pluck';
    string: number;
    fret: number;
    midi: number;
    cents: number;
} | {
    type: 'muted';
    string: number;
} | {
    type: 'marker';
    string: number;
    fret: number;
    midi: number;
    text: string;
} | {
    type: 'select';
    part: string | null;
} | {
    type: 'error';
    message: string;
};
export type Configuration = {
    assets?: string;
    /** Legacy callers load both instruments. Auto waits only for the selected base. */
    loading?: 'eager' | 'auto';
    adaptive?: boolean;
    reusePose?: boolean;
    gpuHands?: boolean;
    audio?: boolean;
    /** Auto uses 2D when both GPU backends are unavailable. Explicit webgl2 requires a context. */
    renderer?: 'auto' | 'webgl2' | '2d';
    initial?: Patch;
    input?: 'play' | 'select' | 'fret';
};
export type Direction = Pick<Patch, 'hands' | 'rig' | 'physics' | 'camera' | 'fingers' | 'labels' | 'markers' | 'guides' | 'hiddenLayers' | 'lighting' | 'callouts' | 'labelStyle' | 'octaves'>;
export type Director = (clock: ClockState, state: GuitarState) => Direction | void;
export type PluckOptions = Pick<Action, 'player' | 'hybrid' | 'velocity' | 'direction'>;
export interface Guitar {
    prepare(input: MusicInput, options?: {
        initial?: Patch;
        direct?: Director;
        bufferLoops?: boolean;
    }): Promise<PrepareResult>;
    viewport(): {
        width: number;
        height: number;
    };
    capture(): Promise<string>;
    checkView(patch: Direction, instrument: Kind): void;
    audioState(): string;
    audition(input: Audition): MusicResult;
    readonly backend: string;
    readonly chart: ReturnType<typeof compileSheet>;
    performance(): PerformanceFrame;
    snapshot(): GuitarState;
    set(patch: Patch): void;
    releaseView(property?: keyof GuitarState['camera'] | 'labels' | 'hands'): void;
    /** Overlay a held note on the current program. The returned release only owns this attack. */
    liveNote(string: number, fret: number, velocity: number): (() => void) | undefined;
    show(cell: Cell): void;
    parts(): Record<string, Part>;
    anchor(string: number, fret: number): Frame;
    project(string: number, fret: number): [number, number];
    pick(x: number, y: number): string | null;
    subscribe(handler: (event: GuitarEvent) => void): () => void;
    pluck(string: number, options?: PluckOptions): void;
    strum(direction?: 'down' | 'up', spreadMs?: number): void;
    stop(): void;
    program(cues: readonly Cue[], direct?: Director, baseline?: GuitarState): Program;
    /**
     * The same as `program`, worked out in small steps. A song of a minute takes a
     * second or two, and the page stays free to respond meanwhile.
     */
    prepareProgram(cues: readonly Cue[], direct?: Director, baseline?: GuitarState): Promise<Program>;
    /** 'fret' toggles a held dot. 'select' emits position or marker for app-directed input. */
    input(mode: NonNullable<Configuration['input']>): void;
    /** Pass true to sound a note even on repeated taps. Pass null to clear the string. */
    fret(string: number, fret: number | null, pluck?: boolean): void;
    locate(x: number, y: number): Address | null;
    projectPart(id: string, offset?: Point): [number, number] | null;
    prepareQuality(kind?: Kind): Promise<void>;
    prepareInstrument(kind: Kind): Promise<void>;
    /** Settles once the canvas shows all of what was last asked for. */
    shown(): Promise<void>;
    switchInstrument(kind: Kind): Promise<boolean>;
    mute(string?: number): void;
    enableAudio(): Promise<void>;
    disableAudio(): void;
    destroy(): void;
}
/** Mount an independent instrument into a host with a CSS width and height.
 * Enable audio explicitly, then start playback from a user gesture. */
export declare function createGuitar(host: HTMLElement, config?: Configuration): Promise<Guitar>;
