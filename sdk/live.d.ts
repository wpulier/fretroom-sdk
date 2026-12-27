import { resolveMusic, type MusicIssue, type Arrangement, type MusicInput, type LessonEvent, type LessonNote } from './authoring.js';
import { type Program, type MutableProgram, type Score } from './score.js';
import type { Guitar } from './guitar.js';
import type { Patch, GuitarState } from './program.js';
import type { Sound } from './sound.js';
import type { Kind, Spec } from './music.js';
export type MusicView = Pick<Patch, 'labels' | 'octaves' | 'hands' | 'camera' | 'hiddenLayers' | 'quality' | 'lighting' | 'labelStyle'> & {
    map?: 'full' | 'current';
};
export type ChangeOptions = {
    when?: 'nextBeat' | 'now';
    correct?: boolean;
};
export type Revision = {
    id: number;
    ok: boolean;
    at?: number;
    beat?: number;
    deferred?: boolean;
    reason?: string;
    issues: MusicIssue[];
};
export type RevisionRequest = Promise<Revision> & {
    readonly id: number;
    readonly proposedAt?: number;
    readonly proposedBeat?: number;
};
export type LessonPlayer = Program & {
    /** Reports the accepted musical boundary, cancellation or rejection. */
    onRevision(handler: (result: Revision) => void): () => void;
    readonly arrangement: Arrangement;
    /** Return an editable snapshot of the current performance in milliseconds. */
    exportMusic(): MusicInput;
    show(options?: MusicView): void;
    view(options: MusicView): void;
    changeChord(chord: string, options?: ChangeOptions): RevisionRequest;
    edit(id: string, patch: Partial<LessonEvent>, options?: ChangeOptions): RevisionRequest;
    destroy(): void;
};
export type PrepareResult = {
    ok: true;
    player: LessonPlayer;
    issues: MusicIssue[];
} | {
    ok: false;
    issues: MusicIssue[];
};
export type Audition = ({
    chord: string;
    stroke?: 'up' | 'down';
} | ({
    note: string | number;
} & LessonNote)) & {
    durationMs?: number;
};
type Host = {
    guitar: Guitar;
    resolve: (...args: Parameters<typeof resolveMusic>) => Promise<ReturnType<typeof resolveMusic>>;
    specs: Record<Kind, Spec>;
    sound: () => Sound | undefined;
    transport: (seq: Score, decorate: (n: GuitarState) => GuitarState) => MutableProgram;
    owns: (program: Program) => boolean;
    guard: () => void;
};
export declare function prepareMusic(host: Host, input: MusicInput): Promise<PrepareResult>;
export {};
