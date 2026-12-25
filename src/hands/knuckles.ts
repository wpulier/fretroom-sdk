import * as T from 'three/webgpu'
import { rig } from './assets/rig.ts'
import { master } from './master.ts'
import { smooth } from '../performance.ts'

// A bent joint shows the bone. The head of each finger bone ends in two knobs with
// one broad crown between them, and the finger is narrower on both sides of it. The
// big knuckles stand up when the finger bends down, the middle one highest, in one
// broad row.
type Moves = {
  at: Uint16Array
  by: Float32Array
  /** How much of it a finger may do that lies against strings. */
  free: Float32Array
}
const bump = (x: number, wide: number) => Math.exp(-((x / wide) ** 2))
// How far each big knuckle stands out, in millimetres, and how wide it is.
const heads = [
  [0, 8.5],
  [0.5, 8],
  [0, 7.5],
  [0.2, 7],
]
// The dips of the bent row are half filled by the skin and the cords that run across
// from one knuckle to the next. How far they come up, in millimetres.
const saddle = 2.6
// A bent finger is as full as a straight one. What the bend presses out of the inside
// of the middle joint rounds the flesh on both sides of the crease, so that two soft
// pads meet in one line. This is how far they stand out, in millimetres, how much more
// the one toward the tip does, how close to the crease they are full, where the one
// toward the palm ends, and how far the crease itself comes out with them.
const full = { high: 2, more: 0.9, near: 2.6, palm: 15, line: 0.62 }
// The modelled hand has a groove across the pad side of each end joint, and the pad
// of the fingertip rises only slowly behind it. A straight joint shows no more than a
// line there. This is how deep each groove is, in millimetres, and how wide toward the
// palm. Toward the tip it runs out over a longer way.
const grooves = [
  [1.1, 3],
  [0.75, 3.4],
  [0.6, 3.6],
  [0.5, 3.4],
]
// How much wider the middle joint of a finger is than the bone behind it. Bent, the
// flesh inside the joint fills about half of the difference again.
const headOver = 1.22
let made: { middle: Moves; inside: Moves; end: Moves; big: Moves }[] | undefined
/** For each finger the skin that changes at its middle joint and its big knuckle. */
export function knuckleSkin() {
  if (made) return made
  const { cage, rest } = master()
  const { p, id, weight, n } = cage
  return (made = rest.slice(1).map((r, f) => {
    const hinge = new T.Vector3(...rig.hinge[f + 1][1])
    const first = r[1].clone().sub(r[0]).normalize(),
      second = r[2].clone().sub(r[1]).normalize()
    const long = r[2].distanceTo(r[1])
    const at = new T.Vector3(),
      by = new T.Vector3()
    const axis = first.clone().add(second).normalize()
    const up = axis.clone().cross(hinge).normalize(),
      side = axis.clone().cross(up)
    if (up.z < 0) {
      up.negate()
      side.negate()
    }
    const some = () => ({
      at: [] as number[],
      by: [] as number[],
      free: [] as number[],
    })
    const middle = some(),
      inside = some(),
      end = some(),
      big = some()
    const last = r[3].clone().sub(r[2]).normalize().add(second).normalize(),
      over = last.clone().cross(hinge).normalize(),
      aside = last.clone().cross(over)
    if (over.z < 0) {
      over.negate()
      aside.negate()
    }
    const [deep, broad] = grooves[f]
    // How wide the finger is there on the straight hand, from the skin on its own bones.
    const across = (from: number, to: number) => {
      let low = 0,
        high = 0
      for (let v = 0; v < n; v++) {
        const x = at
          .fromArray(p, 3 * v)
          .sub(r[1])
          .dot(axis)
        if (x < from || x > to) continue
        let own = 0
        for (let j = 4 * v; j < 4 * v + 4; j++)
          if (id[j] >= 3 * f + 5 && id[j] < 3 * f + 8) own += weight[j] / 65535
        if (own < 0.9) continue
        low = Math.min(low, at.dot(side))
        high = Math.max(high, at.dot(side))
      }
      return high - low
    }
    // How much each side of the first bone gives, so that the head stands out as far
    // on every finger.
    const slim = Math.min(
      1.6,
      Math.max(0, (across(-20, -14) - (across(-2, 2) + 1) / headOver) / 2),
    )
    for (let v = 0; v < n; v++) {
      const x = at
        .fromArray(p, 3 * v)
        .sub(r[1])
        .dot(axis)
      let own = 0
      if (x > -34 && x < long - 1)
        for (let j = 4 * v; j < 4 * v + 4; j++)
          if (id[j] >= 3 * f + 5 && id[j] < 3 * f + 8) own += weight[j] / 65535
      if (own > 0.6) {
        const wide = at.dot(side),
          high = at.dot(up)
        const turn = Math.atan2(wide, high),
          out = Math.hypot(wide, high)
        const back = smooth((2.1 - Math.abs(turn)) / 0.9)
        const knobs =
          bump(x + 1.5, 5) * (bump(turn - 0.76, 0.4) + bump(turn + 0.76, 0.4))
        const crown = bump(x + 1, 5) * bump(turn, 0.36)
        // Seen from the back the joint is the widest place of the finger, by an eighth.
        const wings = bump(x + 0.5, 5.5) * bump(Math.abs(turn) - 1.45, 0.42)
        // Its sides fall away toward the next joint and back along the first bone.
        const flank = bump(Math.abs(turn) - 1.35, 0.7)
        const waist = 0.4 * smooth((x - 3) / 8) * smooth((long - 4 - x) / 8)
        // The first bone is slim behind its head. There the finger is widest lower down.
        const neck =
          slim *
          smooth((-4 - x) / 9) *
          smooth((x + 34) / 14) *
          bump(Math.abs(turn) - 1.6, 0.75) *
          smooth((2.8 - Math.abs(turn)) / 0.8)
        const far =
          ((0.85 * knobs + 0.25 * crown + 0.4 * wings - waist * flank) * back -
            neck) *
          smooth((own - 0.6) / 0.3)
        if (Math.abs(far) > 0.01) {
          by.copy(side)
            .multiplyScalar(wide / out)
            .addScaledVector(up, high / out)
            .multiplyScalar(far)
          middle.at.push(v)
          middle.by.push(...by)
          // A fretting finger leans on strings with its pad and with the side that
          // faces the thumb. What touches them there stays where it is.
          middle.free.push(
            smooth((1.6 - turn) / 0.4) * smooth((turn + 2.4) / 0.4),
          )
        }
      }
      if (own > 0.6) {
        const wide = at.dot(side),
          high = at.dot(up)
        const angle = Math.atan2(wide, high),
          turn = Math.abs(angle),
          out = Math.hypot(wide, high)
        // The index lies against strings and the pick with the side that faces the
        // thumb. There it stays as it was.
        const here = f
          ? 1
          : smooth(((angle < 0 ? angle + 2 * Math.PI : angle) - 2.85) / 0.8)
        // The crease runs across the pad a little beyond the joint, and ends at the
        // middle of each side.
        const from = x - 3.2 * smooth((turn - 1.2) / 1.2),
          end = from < 0 ? full.palm : long - 4
        const pad =
          (full.high + (from < 0 ? 0 : full.more * smooth(from / 6))) *
          smooth((turn - 1.15) / 0.95) *
          (1 - (1 - full.line) * Math.exp(-Math.abs(from) / full.near)) *
          (1 - smooth((Math.abs(from) - 3) / (end - 3)))
        // At the sides the skin is pressed flat, and does not stand out as a lip.
        const lip = bump(x - 6.5, 7) * bump(turn - 1.9, 0.6)
        const far =
          (here * pad - (1.15 - 0.65 * here) * lip) * smooth((own - 0.6) / 0.3)
        if (Math.abs(far) > 0.01) {
          by.copy(side)
            .multiplyScalar(wide / out)
            .addScaledVector(up, high / out)
            .multiplyScalar(far)
          inside.at.push(v)
          inside.by.push(...by)
          inside.free.push(here)
        }
      }
      const past = at
        .fromArray(p, 3 * v)
        .sub(r[2])
        .dot(last)
      if (past > -3 * broad && past < 15) {
        let held = 0
        for (let j = 4 * v; j < 4 * v + 4; j++)
          if (id[j] === 3 * f + 6 || id[j] === 3 * f + 7)
            held += weight[j] / 65535
        const wide = at.dot(aside),
          high = at.dot(over),
          out = Math.hypot(wide, high)
        const far =
          deep *
          bump(past - 1.2, past > 1.2 ? 7 : broad) *
          smooth((Math.abs(Math.atan2(wide, high)) - 1.3) / 0.9) *
          smooth((held - 0.6) / 0.3)
        if (far > 0.01) {
          by.copy(aside)
            .multiplyScalar(wide / out)
            .addScaledVector(over, high / out)
            .multiplyScalar(far)
          end.at.push(v)
          end.by.push(...by)
          // What frets lies against strings here.
          end.free.push(0)
        }
      }
      // The head of the bone in the palm, seen from the back of the hand.
      const back = p[3 * v + 2] - r[0].z
      if (back < 0) continue
      const dx = p[3 * v] - r[0].x,
        dy = p[3 * v + 1] - r[0].y
      if (dx * dx + dy * dy > 22 * 22) continue
      const [tall, size] = heads[f]
      const free = smooth(back / 5)
      const far =
        (tall * bump(dx + 1, size) * bump(dy, size) +
          (saddle / 2) *
            bump(dx, 8) *
            (bump(dy - 10.5, 4.5) + bump(dy + 10.5, 4.5))) *
        free
      if (Math.abs(far) < 0.01) continue
      big.at.push(v)
      big.by.push(0.35 * far, 0, far)
      big.free.push(1)
    }
    const pack = (m: typeof middle) => ({
      at: new Uint16Array(m.at),
      by: new Float32Array(m.by),
      free: new Float32Array(m.free),
    })
    return {
      middle: pack(middle),
      inside: pack(inside),
      end: pack(end),
      big: pack(big),
    }
  }))
}
const add = (
  { at, by, free }: Moves,
  share: number,
  leans: boolean,
  offsets: Float32Array,
) => {
  if (share)
    for (let i = 0; i < at.length; i++) {
      const some = leans ? share * free[i] : share
      for (let c = 0; c < 3; c++) offsets[3 * at[i] + c] += some * by[3 * i + c]
    }
}
/** Lets the bones show where the fingers are bent. A hand that `leans` frets. */
export function bony(
  phi: ArrayLike<number>,
  offsets: Float32Array,
  leans = false,
) {
  knuckleSkin().forEach(({ middle, inside, end, big }, f) => {
    add(middle, smooth((70 * phi[10 * f + 5] - 15) / 50), leans, offsets)
    add(inside, smooth((70 * phi[10 * f + 5] - 20) / 50), leans, offsets)
    // The groove sinks in as the joint bends.
    if (!leans)
      add(end, 1 - smooth((50 * phi[10 * f + 8] - 10) / 30), leans, offsets)
    add(big, smooth((60 * phi[10 * f] - 5) / 50), leans, offsets)
  })
  return offsets
}
