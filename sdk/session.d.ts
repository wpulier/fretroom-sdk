import type { Arrangement, LessonEvent, MusicInput, MusicIssue, Passage } from './authoring.js';
import type { Director, Guitar } from './guitar.js';
import type { LessonPlayer } from './live.js';
import type { GuitarState, Patch } from './program.js';
declare const views: readonly ['front', 'own', 'fret', 'pick', 'thumb', 'side', 'neck'];
export type Anchor = number | {
    beat: number;
} | {
    event: string;
};
export type Shot = Pick<Patch, 'camera' | 'hands' | 'labels' | 'markers' | 'guides' | 'hiddenLayers' | 'lighting' | 'callouts' | 'labelStyle' | 'octaves'> & {
    view?: (typeof views)[number];
};
export type DirectionPoint = Shot & {
    at: Anchor;
    caption?: string;
    /** Transition duration in score milliseconds. Zero is a cut. */
    glide?: number;
};
export type PerformanceSource = {
    music: MusicInput;
    directions?: DirectionPoint[];
    phrases?: {
        id: string;
        title: string;
        from: Anchor;
        to: Anchor;
        instruction?: string;
    }[];
};
export type MusicPiece = PerformanceSource & {
    id: string;
    title: string;
    play: 'music';
};
export type MusicSet = {
    name: string;
    items: MusicPiece[];
};
/** Wrap editable notation for storage. Rendering and transport stay with the player. */
export declare function createMusicPiece(music: MusicInput, options?: {
    id?: string;
    title?: string;
}): MusicPiece;
/** A portable, ordered set of editable scores. No running player or renderer state. */
export declare function createMusicSet(name: string, pieces: readonly (MusicPiece | MusicInput)[]): MusicSet;
export type PerformanceEdit = {
    section?: string;
    expand: true;
} | {
    section: string;
    music: Passage;
} | {
    section?: string;
    event: string;
    patch: Partial<LessonEvent>;
    occurrence?: number;
} | {
    directions: DirectionPoint[];
} | {
    phrases: PerformanceSource['phrases'];
};
/** Edits always work on a copy. A variation never rewrites the other repeats. */
export declare function editPerformance(source: PerformanceSource, edits?: PerformanceEdit[]): PerformanceSource;
export declare function performanceTrack(source: PerformanceSource, a: Arrangement): {
    time: (anchor: Anchor) => number;
    phrases: {
        id: string;
        title: string;
        instruction?: string;
        from: number;
        to: number;
    }[];
    points: {
        at: number;
        caption: string | undefined;
        glide: number;
        shot: {
            hands?: "both" | "fret" | "off" | "pick" | undefined;
            lighting?: "auto" | "player" | undefined;
            labelStyle?: "board" | "flat" | "through" | undefined;
            hiddenLayers?: string[] | undefined;
            callouts?: import("./program.js").Callout[] | undefined;
            labels?: "all" | "finger" | "interval" | "none" | "note" | undefined;
            octaves?: boolean | undefined;
            markers?: import("./program.js").Marker[] | undefined;
            guides?: import("./program.js").Guide[] | undefined;
            camera?: Partial<import("./program.js").Camera>;
            view?: (typeof views)[number];
        };
    }[];
    sample: (ms: number, size: {
        width: number;
        height: number;
    }, kind: GuitarState['instrument'], manual?: Shot) => {
        hands?: "both" | "fret" | "off" | "pick" | undefined;
        lighting?: "auto" | "player" | undefined;
        labelStyle?: "board" | "flat" | "through" | undefined;
        hiddenLayers?: string[] | undefined;
        callouts?: import("./program.js").Callout[] | undefined;
        labels?: "all" | "finger" | "interval" | "none" | "note" | undefined;
        octaves?: boolean | undefined;
        markers?: import("./program.js").Marker[] | undefined;
        guides?: import("./program.js").Guide[] | undefined;
        camera: {
            autoFit?: boolean;
            range: [number, number];
            horizontal: boolean;
            zoom: number;
            roll?: number;
            orbit: [number, number] | null;
            target: import("./music.js").Point | null;
            light: number;
            whole: boolean;
        };
    };
    caption: (ms: number) => string | undefined;
};
export type TransportCommand = {
    action?: 'play' | 'pause' | 'seek' | 'stop';
    at?: Anchor;
    section?: string;
    phrase?: string;
    speed?: number;
    loop?: boolean | [Anchor, Anchor];
};
export declare const performanceCapabilities: () => {
    version: number;
    instruments: string[];
    views: readonly ["front", "own", "fret", "pick", "thumb", "side", "neck"];
    music: string[];
    techniques: string[];
    styles: string[];
    anchors: (string | {
        beat: number;
        event?: undefined;
    } | {
        beat?: undefined;
        event: string;
    })[];
    controls: string[];
    preview: string[];
    live: {
        usage: string;
        labels: string[];
        sections: string;
        example: {
            shot: {
                view: string;
                camera: {
                    orbit: number[];
                    zoom: number;
                };
                labels: string;
                labelStyle: string;
            };
        };
        camera: string;
    };
    occurrence: string;
    example: {
        id: string;
        title: string;
        play: string;
        music: {
            kind: string;
            bpm: number;
            events: ({
                id: string;
                notes: {
                    string: number;
                    fret: number;
                }[];
                duration: number;
            } | {
                id: string;
                notes: string[];
                duration: number;
            })[];
        };
    };
    expand: string;
    edits: ({
        event: string;
        patch: {
            velocity: number;
        };
        directions?: undefined;
    } | {
        event?: undefined;
        patch?: undefined;
        directions: {
            at: number;
            view: string;
        }[];
    })[];
    limits: {
        previewMs: number;
        speed: number[];
    };
    timing: string;
};
type Validation = {
    ok: true;
    issues: MusicIssue[];
    duration: number;
    events?: Arrangement['events'];
} | {
    ok: false;
    issues: MusicIssue[];
};
/** One independent editable performance. Preparing a candidate never claims the transport. */
export declare function createPerformanceSession(g: Guitar, options?: {
    override?: Director;
    quality?: GuitarState['quality'];
    bufferLoops?: boolean;
}): {
    capabilities: typeof performanceCapabilities;
    validate: (input: MusicInput | PerformanceSource, options?: {
        events?: boolean;
        warmLoop?: boolean;
    }) => Promise<Validation>;
    apply: (input: MusicInput | PerformanceSource | PerformanceEdit[], mode?: 'edit' | 'open' | 'undo') => Promise<Validation>;
    exportPiece(id?: string, title?: string): MusicPiece;
    readonly controls: Shot;
    readonly liveLabels: "all" | "finger" | "interval" | "none" | "note" | undefined;
    readonly hasCamera: boolean;
    readonly directedView: "fret" | "front" | "neck" | "own" | "pick" | "side" | "thumb" | undefined;
    readonly player: LessonPlayer;
    readonly track: {
        time: (anchor: Anchor) => number;
        phrases: {
            id: string;
            title: string;
            instruction?: string;
            from: number;
            to: number;
        }[];
        points: {
            at: number;
            caption: string | undefined;
            glide: number;
            shot: {
                hands?: "both" | "fret" | "off" | "pick" | undefined;
                lighting?: "auto" | "player" | undefined;
                labelStyle?: "board" | "flat" | "through" | undefined;
                hiddenLayers?: string[] | undefined;
                callouts?: import("./program.js").Callout[] | undefined;
                labels?: "all" | "finger" | "interval" | "none" | "note" | undefined;
                octaves?: boolean | undefined;
                markers?: import("./program.js").Marker[] | undefined;
                guides?: import("./program.js").Guide[] | undefined;
                camera?: Partial<import("./program.js").Camera>;
                view?: (typeof views)[number];
            };
        }[];
        sample: (ms: number, size: {
            width: number;
            height: number;
        }, kind: GuitarState['instrument'], manual?: Shot) => {
            hands?: "both" | "fret" | "off" | "pick" | undefined;
            lighting?: "auto" | "player" | undefined;
            labelStyle?: "board" | "flat" | "through" | undefined;
            hiddenLayers?: string[] | undefined;
            callouts?: import("./program.js").Callout[] | undefined;
            labels?: "all" | "finger" | "interval" | "none" | "note" | undefined;
            octaves?: boolean | undefined;
            markers?: import("./program.js").Marker[] | undefined;
            guides?: import("./program.js").Guide[] | undefined;
            camera: {
                autoFit?: boolean;
                range: [number, number];
                horizontal: boolean;
                zoom: number;
                roll?: number;
                orbit: [number, number] | null;
                target: import("./music.js").Point | null;
                light: number;
                whole: boolean;
            };
        };
        caption: (ms: number) => string | undefined;
    };
    inspect(): {
        source: PerformanceSource;
        controls: Shot;
        revision: number;
        clock: import("./score.js").ClockState;
        phrases: {
            id: string;
            title: string;
            instruction?: string;
            from: number;
            to: number;
        }[];
        duration: number;
        camera: import("./program.js").Camera;
        backend: string;
        audio: string;
    };
    undo(): Promise<Validation>;
    direct(shot: Shot | null, replace?: boolean): void;
    releaseCamera(): void;
    transport(c: TransportCommand): Promise<import("./score.js").ClockState>;
    preview(type: 'frame' | 'audio', at?: Anchor, duration?: number): Promise<string | AudioBuffer>;
    destroy(): void;
};
export {};
