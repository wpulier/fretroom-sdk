import type { Guitar } from './guitar.js';
export type MidiOptions = {
    mode?: 'play-along' | 'listen' | 'takeover';
    onInput?: (note: {
        channel: number;
        pitch: number;
        velocity: number;
        string: number;
        fret: number;
        pressed: boolean;
    }) => void;
    /** One-based MIDI channel to physical string, e.g. {1:1,2:2}. */
    channelStrings?: Record<number, number>;
    /** Prefer fingerings near this physical fret. */
    position?: number;
};
/** Feed complete MIDI 1.0 channel messages from any host. No hardware requests. */
export declare function createMidiInput(guitar: Guitar, options?: MidiOptions): {
    send: (data: ArrayLike<number>) => boolean;
    reset: (channel?: number) => void;
};
