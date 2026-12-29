import type { Cue, Finger } from '../src/program.ts'
import type { ResolvedEvent } from '../src/authoring.ts'

/** Shared parser for the Playground and the public sheet passage. */
export function chordsIn(text: string): string[]
export function lengths(
  names: string,
  bar: number,
): { name: string; beats: number; at: number }[]
export function degreeOf(distance: number, quality?: string): string
export function chordQuality(quality: string): string
export function harmony(
  cues: readonly Cue[],
  shapes?: { index: number; fingers: Record<number, Finger> }[],
  duration?: number,
  events?: readonly ResolvedEvent[],
): { at: number; name: string }[]
export function chordLabels(
  name: string,
  frets: readonly (number | null)[],
  tuning: readonly number[],
  capo: number,
): { root?: string; roles?: Record<number, string> }
