import type { Action, Camera, Cue } from '../src/program'
type Size = { width: number; height: number }
type Path = (time: number, room?: number) => number
export function camera(
  size: Size,
  look: { view: string; kind: string; zoom: number },
  path: Path,
  time: number,
): Camera
export function neck(cues: Cue[]): Camera
export function onTheWay(
  size: Size,
  from: Camera,
  to: Camera,
  t: number,
  scale: number,
): Camera
export function handPath(
  cues: Cue[],
  duration: number,
  scale: number,
  options?: { overhead?: boolean },
): Path
export function trackedNeck(
  size: Size,
  view: Camera,
  scale: number,
  path: Path,
  time: number,
): Camera
export function openShift(
  gap: number,
  distance: number,
  actions?: Action[],
): number
