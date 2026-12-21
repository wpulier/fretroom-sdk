import type { Guitar } from './guitar.js';
import type { Address, Cue, GuitarState } from './program.js';
import type { ClockState } from './score.js';
export type Question = {
    prompt: string;
    /** Each alternative can be a single contact or an unordered fingering. */
    answers: Address[][];
    correct: string;
    retry: string;
    pass?: string;
    fail?: string;
};
export type Step = {
    id: string;
    title: string;
    cues: Cue[];
    question?: Question;
    next?: string;
};
export type Lesson = {
    version: 2;
    id: string;
    title: string;
    /** Frozen in the exported definition so sparse cues replay on a new host. */
    initial?: GuitarState;
    steps: Step[];
};
export type Progress = {
    lesson: string;
    step: string;
    clock: ClockState;
    attempts: number;
    solved: string[];
    result: 'correct' | 'retry' | 'ready';
};
export declare function createLesson(g: Guitar, source: Lesson): {
    open: (id: string) => void;
    next: () => string | undefined;
    submit: (input: Address | Address[]) => {
        ok: boolean;
        feedback: string;
        next: string | undefined;
    };
    snapshot: () => Progress;
    restore: (p: Progress) => void;
    readonly player: import("./score.js").Program;
    readonly step: Step;
    definition: () => Lesson;
};
