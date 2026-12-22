import * as T from 'three/webgpu'
import { type Point } from '../music.ts'
import {
  clamp,
  smooth,
  type DigitPose,
  type HandReport,
} from '../performance.ts'

export const V = (p: Point = [0, 0, 0]) => new T.Vector3(...p)
export const vv = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
export const pt = (v: T.Vector3) => v.toArray() as Point
export const degree = Math.PI / 180
export const rotation = (r: Point = [0, 0, 0]) =>
  new T.Quaternion().setFromEuler(
    new T.Euler(r[0] * degree, r[1] * degree, r[2] * degree),
  )
export const unit = (v: T.Vector3, backup = vv(1, 0, 0)) =>
  v.lengthSq() > 0.000001 ? v.normalize() : backup.clone()
export const up = vv(0, 1, 0),
  across = vv(0, 0, 1)
export type Vec = T.Vector3
export function axes(tangent: Vec, side: Vec, sign: number, roll = 0) {
  const x = unit(tangent.clone())
  const z = unit(
    x.clone().cross(side),
    Math.abs(x.y) < 0.9 ? up : across,
  ).multiplyScalar(sign)
  const y = unit(z.clone().cross(x)).multiplyScalar(sign)
  if (roll) {
    y.applyAxisAngle(x, roll)
    z.applyAxisAngle(x, roll)
  }
  return new T.Matrix4().makeBasis(x, y, z)
}
export function transform(from: Vec, to: Vec, basis: T.Matrix4) {
  return basis.setPosition(to.clone().sub(from.clone().applyMatrix4(basis)))
}
export const lengths = (chain: Vec[]) =>
  chain.slice(1).map((p, i) => p.distanceTo(chain[i]))
export function solve(
  m: Vec,
  tip: Vec,
  end: Vec,
  elbow: Vec,
  [a, b, c]: number[],
) {
  // The middle joint lives on the intersection circle of two phalanges.
  // Relax the distal angle before reaching the extension limit.
  const reach = tip.clone().sub(m)
  const reachLimit = a + b + c - 0.55
  if (reach.length() > reachLimit) {
    reach.setLength(reachLimit)
    tip.copy(m).add(reach)
  }
  const dir = unit(end.clone())
  let dip = tip.clone().addScaledVector(dir, -c)
  const limit = a + b - 0.5
  if (dip.distanceTo(m) > limit) {
    const length = reach.length()
    const x = unit(reach)
    const tangent = unit(dir.clone().addScaledVector(x, -dir.dot(x)), up)
    const cosine = clamp(
      (length * length + c * c - limit * limit) / (2 * length * c),
    )
    dir
      .copy(x)
      .multiplyScalar(cosine)
      .addScaledVector(tangent, Math.sqrt(1 - cosine * cosine))
    dip = tip.clone().addScaledVector(dir, -c)
  }
  const axis = unit(dip.clone().sub(m)),
    d = Math.max(0.001, m.distanceTo(dip))
  const pole = unit(
    elbow.clone().addScaledVector(axis, -axis.dot(elbow)),
    across,
  )
  const run = Math.max(0, Math.min(a, (d * d + a * a - b * b) / (2 * d)))
  const pip = m
    .clone()
    .addScaledVector(axis, run)
    .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - run * run)))
  if (d > a + b) pip.lerpVectors(m, dip, a / (a + b))
  return [m, pip, dip, tip]
}
// Share the required curl between the two interphalangeal joints.
// Resolve the bend from the endpoint distance instead of forcing a vertical
// last link on every idle finger. The pole keeps the curl in the palm plane.
export function curlDirection(
  start: Vec,
  tip: Vec,
  pole: Vec,
  [a, b, c]: number[],
  ratio: number,
) {
  const chord = tip.clone().sub(start)
  const sq = chord.lengthSq()
  const axis = unit(chord)
  const tangent = unit(pole.clone().addScaledVector(axis, -axis.dot(pole)))
  let lo = 0,
    hi = 1.98
  for (let iteration = 0; iteration < 11; iteration++) {
    const k = (lo + hi) / 2
    const span =
      a * a +
      b * b +
      c * c +
      2 *
        (a * b * Math.cos(k) +
          b * c * Math.cos(k * ratio) +
          a * c * Math.cos(k * (1 + ratio)))
    if (span > sq) lo = k
    else hi = k
  }
  const turn = lo * (1 + ratio)
  const last =
    turn -
    Math.atan2(
      b * Math.sin(lo) + c * Math.sin(turn),
      a + b * Math.cos(lo) + c * Math.cos(turn),
    )
  return axis
    .multiplyScalar(Math.cos(last))
    .addScaledVector(tangent, -Math.sin(last))
}
// An endpoint and an independent tip direction leave the two hinges free
// to buckle in different planes. Choose the curl from reach, with both
// joints bending about the same axis. Re-evaluate after fitting the skin.
export function fingerArc(
  m: Vec,
  tip: Vec,
  lens: number[],
  digit: number,
  right: boolean,
  sideways = 0,
) {
  const axis = unit(tip.clone().sub(m))
  const pole = digit
    ? vv(-0.1, 1, (digit - 2.5) * 0.117 - sideways)
    : right
      ? vv(-0.38, 0.1 - sideways, -1)
      : vv(0, -0.18, -1)
  // Project against the whole finger. Projecting only against the first
  // two links can flip the hinge as the fingertip lifts above the hand.
  pole.addScaledVector(axis, -axis.dot(pole))
  const span = tip.distanceTo(m) / (lens[0] + lens[1] + lens[2])
  const ratio = digit ? 0.69 + 0.79 * smooth((span - 0.57) / 0.29) : 0.35
  return solve(m, tip, curlDirection(m, tip, pole, lens, ratio), pole, lens)
}
export function chainPose(
  cfg: DigitPose,
  m: Vec,
  tip: Vec,
  articulate: () => Vec[],
  lens: number[],
  F: Vec,
  D: Vec,
  sg: number,
) {
  if (cfg.joints) return cfg.joints.map((p) => V(p))
  if (cfg.curl) {
    const path = [m]
    let flex = 0
    for (let i = 0; i < 3; i++) {
      flex += cfg.curl[i] * degree
      const tangent = F.clone()
        .multiplyScalar(Math.cos(flex))
        .addScaledVector(D, -Math.sin(flex))
        .applyAxisAngle(D, (cfg.spread ?? 0) * degree * sg)
      path.push(path[i].clone().addScaledVector(tangent, lens[i]))
    }
    return path
  }
  if (cfg.target) tip.copy(V(cfg.target))
  tip.add(V(cfg.offset))
  tip.y += cfg.lift ?? 0
  if (cfg.spread)
    tip
      .sub(m)
      .applyAxisAngle(D, cfg.spread * degree * sg)
      .add(m)
  return articulate()
}
export type Pose = {
  bones: T.Matrix4[]
  report: HandReport
  squeeze?: { point: Vec; normal: Vec; amount: number }
}
