// How a hand with a pick moves: the wrist makes the strokes, the free fingers
// tuck in loosely above the strings, and in a hybrid grip they pluck beside it.
// How a bare hand moves: long fingers land on the strings and curl into the palm,
// and the palm sways as the thumb crosses the basses.
import assert from 'node:assert/strict'
import { Hands, models, phrase } from './hand-fixture.mjs'
import { measure } from './anatomy-measure.mjs'
const { perform } = await import('../src/hands.ts')
const { anatomy } = await import('../src/hands/bind.ts')
const { songs } = await import('../examples/songs/songs.js')

const open = { frets: [0, 0, 0, 0, 0, 0] }
const pluck = (string, player = 'pick', hybrid) => ({
  type: 'pluck',
  string,
  player,
  ...(hybrid && { hybrid }),
})
const line = (notes, step) => [
  ...notes.map((actions, i) => ({
    at: 400 + i * step,
    actions,
    ...(i ? {} : { set: open }),
  })),
  { at: 1000 + notes.length * step },
]
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))
const span = (list) => Math.max(...list) - Math.min(...list)
const middleOf = (list) => list.toSorted((a, b) => a - b)[list.length >> 1]
// Seen square on to the top, the angle between a line and the strings.
const across = (from, to) =>
  (Math.atan2(to[0] - from[0], from[2] - to[2]) * 180) / Math.PI
const between = (a, b) => a.map((v, i) => (v + b[i]) / 2)
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0)
// The two ways the songs page looks at the hand: from over the player's knee,
// and along the strings from the neck.
const cameras = {
  above: [-0.271, 0.68, -0.682],
  along: [-0.033, 0.063, -0.997],
}
// Room between neighbouring fingertips along the row of knuckles, as a camera
// sees them. Below zero they have changed places.
const order = (fingers, eye) => {
  const row = fingers.pinky[0].map((v, k) => v - fingers.index[0][k])
  const flat = row.map((v, k) => v - dot(row, eye) * eye[k])
  const [middle, ring, pinky] = ['middle', 'ring', 'pinky'].map(
    (d) => dot(fingers[d][3], flat) / Math.hypot(...flat),
  )
  return [ring - middle, pinky - ring]
}
// Half the width of each finger at its knuckle, middle joint, end joint and tip.
const girth = {
  index: [10.6, 10, 8.6, 8.5],
  middle: [10.3, 9.7, 8.4, 8.5],
  ring: [9.7, 9.1, 8.1, 8],
  pinky: [9, 8.4, 7.3, 7.1],
}
// The light between a finger and the one before it, from the web to its last link: how
// far its skin stands off on average, in millimetres.
const light = (fingers, name, before) => {
  const [own, other] = [fingers[name], fingers[before]]
  const places = [0.5, 0.75, 1, 1.5, 2, 2.5].map((at) => {
    const k = Math.min(1, Math.floor(at)) + (at > 2 ? 1 : 0)
    const part = at - k
    const spot = own[k].map((v, n) => v + part * (own[k + 1][n] - v))
    const half = girth[name][k] + part * (girth[name][k + 1] - girth[name][k])
    const air = [0, 1, 2].map((m) => {
      const way = other[m + 1].map((v, n) => v - other[m][n])
      const from = spot.map((v, n) => v - other[m][n])
      const along = Math.min(1, Math.max(0, dot(from, way) / dot(way, way)))
      const near = girth[before]
      return (
        Math.hypot(...from.map((v, n) => v - along * way[n])) -
        half -
        near[m] -
        along * (near[m + 1] - near[m])
      )
    })
    return Math.max(0, Math.min(...air))
  })
  return places.reduce((sum, v) => sum + v, 0) / places.length
}
// A fingertip that sticks out behind the others, while the finger it belongs to is hidden
// by them, looks like a loose lump. How far it does to a camera, in millimetres.
const pokes = (fingers, name, eye) => {
  const flat = Math.hypot(eye[0], eye[2])
  const side = [eye[2] / flat, 0, -eye[0] / flat]
  const up = [eye[1] * side[2], flat, -eye[1] * side[0]]
  const seen = (p) => [side, up, eye].map((way) => dot(p, way))
  const others = Object.keys(girth).filter((d) => d !== name)
  const outside = ([x, y, near]) => {
    let least = Infinity
    for (const d of others)
      for (const k of [0, 1, 2]) {
        const [a, b] = [fingers[d][k], fingers[d][k + 1]].map(seen)
        const [w, h] = [b[0] - a[0], b[1] - a[1]]
        const part = ((x - a[0]) * w + (y - a[1]) * h) / (w * w + h * h)
        const along = Math.min(1, Math.max(0, part))
        if (a[2] + along * (b[2] - a[2]) < near) continue
        const apart = Math.hypot(a[0] + along * w - x, a[1] + along * h - y)
        const wide = girth[d][k] + along * (girth[d][k + 1] - girth[d][k])
        least = Math.min(least, apart - wide)
      }
    return least
  }
  const [joint, [x, y, near]] = fingers[name].slice(2).map(seen)
  if (outside(joint) > 0) return 0
  const round = Array.from({ length: 24 }, (_, n) => (n * Math.PI) / 12)
  const far = girth[name][3]
  return Math.max(
    0,
    ...round.map((w) =>
      outside([x + far * Math.cos(w), y + far * Math.sin(w), near]),
    ),
  )
}
// A passage nobody wrote, for rules that hold whatever is played.
const passage = (seed, notes, steps = [110, 150, 220, 330]) => {
  let n = seed * 7919 + 13
  const pick = (list) => {
    n = (n * 1664525 + 1013904223) >>> 0
    return list[Math.floor((n / 4294967296) * list.length)]
  }
  let at = 400
  const cues = Array.from({ length: 44 }, (_, i) => {
    const cue = { at, actions: notes(pick), ...(i ? {} : { set: open }) }
    at += pick(steps)
    return cue
  })
  return [...cues, { at: at + 400 }]
}
const picked = (pick) => {
  const [from, to, direction] = pick([
    [6, 1, 'down'],
    [6, 3, 'down'],
    [1, 6, 'up'],
    [1, 4, 'up'],
  ])
  return pick([0, 1])
    ? [{ type: 'strum', from, to, direction, duration: pick([45, 70, 95]) }]
    : [pluck(pick([1, 2, 3, 4, 5, 6]))]
}
const mixed = (pick) => {
  const notes = [
    pluck(pick([4, 5, 6]), 'pick', true),
    pluck(pick([2, 3]), 'middle', true),
    pluck(1, 'ring', true),
  ]
  return pick([[0], [0, 1], [0, 2], [1, 2], [0, 1, 2]]).map((k) => notes[k])
}

// A slow bass with a finger or two now and then.
const spare = (pick) => [
  pluck(pick([4, 5, 6]), 'thumb'),
  ...pick([[], [], [0], [1], [2], [0, 1], [1, 2]]).map(
    (k) => [pluck(3, 'index'), pluck(2, 'middle'), pluck(1, 'ring')][k],
  ),
]

for (const spec of models) {
  const frames = (cues, from, to, step = 4) => {
    const sample = phrase(spec, cues)
    const list = []
    for (let t = from; t <= to; t += step) {
      const { o, rows } = sample(t)
      const {
        right: pose,
        pick,
        report,
      } = perform({ ...o, hands: 'pick' }, rows, 'pick')
      list.push({
        t,
        o,
        rows,
        ...pose.report,
        blade: pick?.point,
        normal: report.blade?.normal,
        turns: measure(pose),
      })
    }
    return list
  }

  // Alternate picking that rocks between two strings.
  const rocking = Array.from({ length: 12 }, (_, i) => [pluck(i % 2 ? 2 : 4)])
  const stroke = frames(line(rocking, 150), 900, 1800)
  const travel = {
    pick: span(stroke.map((f) => f.fingers.index[3][0])),
    wrist: span(stroke.map((f) => f.wrist[0])),
  }
  assert.ok(travel.pick > 12, `${spec.id} pick only moves ${travel.pick} mm`)
  assert.ok(
    travel.wrist < 0.5 * travel.pick,
    `${spec.id} the arm moves ${travel.wrist} mm for ${travel.pick} mm of pick`,
  )

  // A pick stands nearly upright in the hand. On film a viewer sees its edge between
  // the two pads, and hardly any of its face.
  const upright = stroke.map(
    (f) => (Math.asin(Math.abs(f.normal[1])) * 180) / Math.PI,
  )
  assert.ok(
    middleOf(upright) < 14,
    `${spec.id} the pick leans ${middleOf(upright)} degrees and shows its face`,
  )

  // The other three fingers are neither a fist nor straight, and they stay clear.
  const six = [6, 5, 4, 3, 2, 1].map((s) => [pluck(s)])
  for (const f of frames(line(six, 420), 400, 2700, 12))
    for (const digit of ['middle', 'ring', 'pinky']) {
      const { pip } = f.turns[digit]
      assert.ok(
        pip > 18 && pip < 101,
        `${spec.id} ${digit} bends ${pip} degrees at ${f.t}`,
      )
      const above = f.fingers[digit][3][1] - f.rows[0].pickRest[1]
      assert.ok(above > 9, `${spec.id} ${digit} ${above} mm up at ${f.t}`)
    }

  // They ride along quietly while the pick plays single notes, and do not clench at
  // every stroke. Take any seventh of a second.
  const tune = [6, 4, 5, 3, 4, 2, 3, 1, 2, 4, 3, 5].map((s) => [pluck(s)])
  const ride = frames(line(tune, 230), 700, 3000, 20)
  const clench = ['middle', 'ring', 'pinky'].map((digit) =>
    Math.max(
      ...ride
        .slice(7)
        .flatMap((_, i) =>
          ['mcp', 'pip'].map((joint) =>
            span(ride.slice(i, i + 8).map((f) => f.turns[digit][joint])),
          ),
        ),
    ),
  )
  assert.ok(
    clench.every((turn) => turn < 17),
    `${spec.id} idle fingers clench by ${clench.map(Math.round)} degrees`,
  )
  // Nor are they a claw that keeps its shape. In film the room between the middle joints
  // of the index on the pick and of the middle finger changes by 5 to 9 mm with every
  // stroke. Take any half second.
  const claw = ride.map(({ fingers }) =>
    distance(fingers.index[1], fingers.middle[1]),
  )
  const loosens = Math.min(
    ...claw.slice(25).map((_, i) => span(claw.slice(i, i + 26))),
  )
  assert.ok(
    loosens > 4,
    `${spec.id} idle fingers move ${loosens} mm against the index in half a second`,
  )

  // On pictures of players the waiting fingers lie against each other like a loose
  // fist, and do not stand apart like the prongs of a fork. The first of them loosens
  // from the index with every stroke, so there it is a little more. The little finger
  // goes with the ring finger too while that one waits to pluck beside the pick.
  // Over the bass strings, for beside the switch of the electric they fold deeper.
  const lit = (list, name, before) =>
    middleOf(list.map((f) => light(f.fingers, name, before)))
  const low = ride.filter((f) => f.blade.x < 0)
  const bundle = [
    ['middle', 'index', 4],
    ['ring', 'middle', 4.5],
    ['pinky', 'ring', 3],
  ].map(([name, before, most]) => {
    const air = lit(low, name, before)
    assert.ok(
      air < most,
      `${spec.id} ${name} hangs ${air} mm off the ${before} finger`,
    )
    return air.toFixed(1)
  })
  const lumps = ['ring', 'pinky'].map((name) => {
    const list = ride.map((f) => pokes(f.fingers, name, cameras.above))
    const most = list.toSorted((a, b) => a - b)[Math.floor(0.9 * list.length)]
    assert.ok(
      most < 2,
      `${spec.id} ${name} fingertip sticks out ${most} mm behind the others`,
    )
    return most.toFixed(1)
  })
  const pair = tune.map(([{ string }], i) => [
    pluck(Math.max(4, string), 'pick', true),
    ...(i % 3 ? [] : [pluck(1, 'ring', true)]),
  ])
  const alone = lit(frames(line(pair, 300), 700, 3600, 20), 'pinky', 'ring')
  assert.ok(
    alone < 4,
    `${spec.id} pinky hangs ${alone} mm off a ring finger that plucks`,
  )
  bundle.push(alone.toFixed(1))

  // The blade leans and goes in ahead of the wire, but it heads for that place all
  // the way down and never backs away from the string that it is about to strike.
  const ways = tune.map((_, i) => (i % 2 ? 'up' : 'down'))
  const steps = tune.map(([note], i) => [{ ...note, direction: ways[i] }])
  const retreat = ways.map((way, i) => {
    const side = way === 'up' ? -1 : 1
    const at = 400 + 420 * i
    const tips = frames(line(steps, 420), at - 45, at - 1, 1).map(
      (f) => side * f.blade.x,
    )
    return Math.max(
      ...tips.map((x, k) => Math.max(...tips.slice(0, k + 1)) - x),
    )
  })
  assert.ok(
    Math.max(...retreat) < 0.4,
    `${spec.id} pick backs away from the string by ${Math.max(...retreat)} mm`,
  )

  // Two free fingers on neighbouring strings land a fingertip apart. Neither
  // snaps into place, before the pluck or after it.
  const pinch = [
    pluck(5, 'pick', true),
    pluck(3, 'middle', true),
    pluck(2, 'ring', true),
  ]
  const cues = line([pinch, [pluck(4, 'pick', true)], pinch], 480)
  let last
  for (const f of frames(cues, 100, 1900, 1)) {
    if (last)
      for (const digit of ['middle', 'ring', 'pinky']) {
        const speed = distance(f.fingers[digit][3], last.fingers[digit][3])
        assert.ok(
          speed < 1.5,
          `${spec.id} ${digit} moves ${speed} mm in a ms at ${f.t}`,
        )
      }
    last = f
    if (f.t !== 400) continue
    const apart = distance(f.fingers.middle[3], f.fingers.ring[3])
    assert.ok(apart > 14, `${spec.id} pads ${apart} mm apart`)
  }
  // One plays and the other waits. They come down together and keep their order.
  for (const [player, string, waits, side] of [
    ['ring', 1, 'middle', 1],
    ['middle', 1, 'ring', -1],
  ]) {
    const notes = Array.from({ length: 4 }, () => [
      pluck(3, 'pick', true),
      pluck(string, player, true),
    ])
    for (const f of frames(line(notes, 600), 990, 1010, 5)) {
      const [plays, idle] = [player, waits].map((d) => f.fingers[d][3][0])
      const past = side * (idle - plays)
      assert.ok(
        past < 8,
        `${spec.id} ${waits} crosses the ${player} by ${past} mm`,
      )
    }
  }

  // How far the last link of a finger points back toward the bass, where 0 is
  // straight down into the strings.
  const hooked = ([knuckle, joint, last, tip]) => {
    const way = [0, 2].map((k) => joint[k] - knuckle[k])
    const back =
      -[0, 2].reduce((sum, k, i) => sum + (tip[k] - last[k]) * way[i], 0) /
      Math.hypot(...way)
    return (Math.atan2(back, last[1] - tip[1]) * 180) / Math.PI
  }
  // A finger reaches its string long. The last link points down at it, not back
  // toward the bass like a hook, and the middle joint bends on after the note.
  const landing = {}
  for (const [player, string] of [
    ['index', 3],
    ['index', 2],
    ['middle', 2],
    ['middle', 1],
    ['ring', 1],
  ]) {
    const notes = [[pluck(5, 'thumb')], [pluck(string, player)]]
    const list = frames(line(notes, 500), 880, 1010, 10)
    const [hit, after] = [880, 1000].map((t) => list.find((f) => f.t === t))
    const hook = hooked(hit.fingers[player])
    const curl = after.turns[player].pip - hit.turns[player].pip
    const where = [spec.id, player, string].join(' ')
    landing[player + string] = +hook.toFixed(0)
    assert.ok(hook < 25, `${where} hooks back ${hook} degrees`)
    assert.ok(curl > 8, `${where} only curls ${curl} degrees after the note`)
  }

  // Seen from the front, the forearm, the base of the thumb and the thumb make one
  // long shallow line, without a notch at the wrist. On the low E string the
  // thumb opens a little past straight. The wrist is carried about as high as the
  // knuckles, and the waiting fingers reach down to the strings too.
  const stance = {}
  for (const string of [6, 5, 4]) {
    const cues = line([[pluck(3, 'index')], [pluck(string, 'thumb')]], 700)
    const [f] = frames(cues, 1100, 1100)
    const [base, joint, , tip] = f.fingers.thumb
    const arm = across(f.arm, f.wrist)
    const wide = string === 6 ? 12 : 0
    const [first, second] = [
      across(base, joint) - arm,
      across(joint, tip) - arm,
    ]
    stance['thumb' + string] = [first, second].map(Math.round)
    assert.ok(
      Math.abs(first) < 14 + wide && Math.abs(second) < 18 + wide,
      `${spec.id} thumb on ${string} leaves the forearm by ${first}, ${second} degrees`,
    )
  }
  const [waiting] = frames(
    line([[pluck(5, 'thumb')], [pluck(5, 'thumb')]], 2000),
    1700,
    1700,
  )
  const heights = [waiting.wrist[1], waiting.fingers.middle[0][1]]
  const bent = ['index', 'middle', 'ring'].map((d) =>
    hooked(waiting.fingers[d]),
  )
  Object.assign(stance, {
    heights: heights.map(Math.round),
    bent: bent.map(Math.round),
  })
  assert.ok(
    heights[0] > 64 && heights[1] - heights[0] < 17,
    `${spec.id} the hand hangs from the wrist: ${heights} mm`,
  )
  assert.ok(
    bent.every((hook) => hook < 20),
    `${spec.id} waiting fingers hook back ${bent.map(Math.round)} degrees`,
  )

  // The palm gives way to a thumb that alternates between the basses, but never
  // so much that the arm seems to play the notes.
  const bass = Array.from({ length: 10 }, (_, i) => [
    pluck(i % 2 ? 4 : 6, 'thumb'),
  ])
  const palm = frames(line(bass, 400), 1200, 4000, 8).map(
    (f) => f.pick?.origin ?? f.origin,
  )
  const sway = Math.hypot(...[0, 2].map((k) => span(palm.map((p) => p[k]))))
  assert.ok(sway > 3 && sway < 12, `${spec.id} palm sways ${sway} mm`)

  // A bare hand gives with every string it pulls, while the thumb rests. The wrist
  // moves and the hand rolls, never by a jolt. The other hand
  // may let go of a string that still rings.
  const pulls = [3, 2, 1, 2, 3, 2, 1, 2].map((s, i) => [
    pluck(s, { 3: 'index', 2: 'middle', 1: 'ring' }[s]),
    ...(i ? [] : [pluck(5, 'thumb')]),
  ])
  const held = line(pulls, 240).flatMap((cue, i) =>
    i % 2 || !cue.actions
      ? [cue]
      : [
          { ...cue, set: { frets: [0, 0, 2, 2, 2, 0] } },
          { at: cue.at + 60, set: open },
        ],
  )
  const giving = frames(held, 700, 2200, 2).map((f) => {
    const { wrist, origin, fingers } = f.pick ?? f
    const row = fingers.pinky[0].map((v, k) => v - fingers.index[0][k])
    return {
      t: f.t,
      origin,
      wrist,
      roll: (Math.asin(row[1] / Math.hypot(...row)) * 180) / Math.PI,
    }
  })
  const life = [880, 1120, 1360, 1600].map((at) => {
    const part = giving.filter((f) => f.t >= at - 100 && f.t <= at + 140)
    return {
      wrist: Math.hypot(
        ...[0, 1, 2].map((k) => span(part.map((f) => f.wrist[k]))),
      ),
      roll: span(part.map((f) => f.roll)),
    }
  })
  const least = {
    wrist: Math.min(...life.map((l) => l.wrist)),
    roll: Math.min(...life.map((l) => l.roll)),
  }
  assert.ok(
    least.wrist > 0.8 && least.roll > 2,
    `${spec.id} the hand is locked: ${JSON.stringify(least)} in one pull`,
  )
  const jolt = Math.max(
    ...giving.slice(2).map((f, i) => {
      const [a, b] = [giving[i], giving[i + 1]]
      return (
        Math.hypot(
          ...f.origin.map((v, k) => v - 2 * b.origin[k] + a.origin[k]),
        ) / 2
      )
    }),
  )
  assert.ok(jolt < 0.06, `${spec.id} the palm jolts by ${jolt} mm a ms`)

  // Fingers with nothing to do are not a mitten. Each hangs with a curl of its
  // own, less from the middle to the little finger.
  const waits = (list) =>
    ['middle', 'ring', 'pinky'].map((d) =>
      middleOf(list.map((f) => f.turns[d].pip)),
    )
  const beside = [6, 5, 4, 3].map((s) => [pluck(s, 'pick', true)])
  const idle = {
    pick: waits(frames(line(six, 420), 400, 2700, 24)),
    hybrid: waits(frames(line(beside, 420), 400, 1900, 24)),
    bare: waits(frames(line(bass, 400), 1200, 4000, 24)),
  }
  for (const [hand, [middle, ring, little]] of Object.entries(idle)) {
    const steps = [middle - ring, ring - little]
    const apart = hand === 'hybrid' ? [6, 5] : [7, 9]
    assert.ok(
      steps.every((d, k) => Math.abs(d) > apart[k]),
      `${spec.id} ${hand} fingers curl alike: ${idle[hand].map(Math.round)}`,
    )
  }

  // The tips of a bare hand wait side by side, each a little outside and close above
  // the string it plays next or the one that is its own. That holds for as long as no
  // finger plucks, whatever is played. On its way between the two a tip may be over
  // either. A thumb that plays string 3 or a higher one comes up under the index, on the
  // string that the index waits for. The whole row moves on for it and is back once the
  // thumb is gone, so nothing counts from 150 ms before such a note to 150 ms after it.
  const own3 = { index: 3, middle: 2, ring: 1 }
  const rests = { out: [Infinity, -Infinity], up: 0 }
  // The thumb reaches for the low string with all of its joints, and does not stand
  // up at the middle one alone. What is left comes from the end joint, which bends no
  // further than in film while it plays.
  const humps = []
  for (const [name, cues] of [
    ...songs
      .filter((song) => song.style === 'fingerstyle')
      .map((s) => [s.id, s.cues]),
    ...[7, 777, 12345].map((seed) => [
      seed,
      passage(seed, spare, [400, 550, 700]),
    ]),
  ]) {
    const notes = cues.flatMap(({ at, actions = [] }) =>
      actions.filter((a) => a.type === 'pluck').map((a) => ({ at, ...a })),
    )
    for (const f of frames(
      cues,
      900,
      Math.min(cues.at(-1).at - 900, 20000),
      60,
    )) {
      if (
        f.o.strokes.some(
          (h) => h.player === 'thumb' && h.string === 6 && Math.abs(h.age) < 60,
        )
      )
        humps.push(f.turns.thumb.thumbMcp)
      if (
        f.o.strokes.some((h) => own3[h.player] && h.age > -120 && h.age < 300)
      )
        continue
      if (
        f.o.strokes.some(
          (h) => h.player === 'thumb' && h.string < 4 && Math.abs(h.age) < 150,
        )
      )
        continue
      for (const [player, home] of Object.entries(own3)) {
        const next = notes.find((n) => n.player === player && n.at > f.t)
        const tip = f.fingers[player][3]
        const over = [home, next?.string ?? home].map((n) => {
          const { wire, saddle } = f.rows[6 - n]
          const k = (tip[2] - wire[2]) / (saddle[2] - wire[2])
          return [0, 1].map((a) => tip[a] - wire[a] - k * (saddle[a] - wire[a]))
        })
        const out = over.map(([x]) => x)
        const up = Math.min(...over.map(([, y]) => y))
        rests.out = [
          Math.min(rests.out[0], Math.max(...out)),
          Math.max(rests.out[1], Math.min(...out)),
        ]
        rests.up = Math.max(rests.up, up)
        assert.ok(
          Math.max(...out) > 0 && Math.min(...out) < 9 && up < 14,
          `${spec.id} ${name} ${player} waits ${out.map(Math.round)} mm outside its strings and ${up} mm above at ${f.t}`,
        )
      }
    }
  }
  const hump = middleOf(humps)
  assert.ok(
    hump < 36,
    `${spec.id} the middle joint of the thumb folds ${hump} degrees on the low string`,
  )

  // The hand stays in line with the forearm through a strum of all six strings,
  // and the forearm turns over to carry it.
  const strum = (from, to, direction) => [
    { type: 'strum', from, to, direction, duration: 70 },
  ]
  const strums = frames(
    line([strum(6, 1, 'down'), strum(1, 6, 'up'), strum(6, 1, 'down')], 500),
    800,
    1500,
  )
  const swing = strums.map((f) => {
    const { arm, wrist, fingers } = f.pick ?? f
    const knuckles = between(fingers.index[0], fingers.middle[0])
    const row = fingers.pinky[0].map((v, k) => v - fingers.index[0][k])
    const along = wrist.map((v, k) => v - arm[k])
    const part =
      row.reduce((sum, v, k) => sum + v * along[k], 0) /
      along.reduce((sum, v) => sum + v * v, 0)
    const [x, y, z] = row.map((v, k) => v - part * along[k])
    return {
      bend: across(wrist, knuckles) - across(arm, wrist),
      roll: (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI,
    }
  })
  const bend = swing.map((f) => f.bend)
  assert.ok(
    Math.min(...bend) > -9.5 && Math.max(...bend) < 9.5,
    `${spec.id} a strum bends the wrist ${Math.min(...bend)} to ${Math.max(...bend)}`,
  )
  const over = span(swing.map((f) => f.roll))
  assert.ok(
    over > 30,
    `${spec.id} the forearm only turns ${over} degrees in a strum`,
  )

  // What a viewer sees of a strum. The hand swings at the wrist, so that its back
  // and the thumb turn from the first string to the last, and the arm turns round
  // with it. In filmed strums the back of the hand turns about 20 degrees, the
  // thumb 26 and the forearm 7, all of them round within one picture of a film.
  // Ask for at least half of that.
  const brush = Array.from({ length: 7 }, (_, i) =>
    i % 2 ? strum(1, 6, 'up') : strum(6, 1, 'down'),
  )
  const seen = frames(line(brush, 220), 1060, 1760, 2).map((f) => {
    const { arm, wrist, fingers } = f.pick ?? f
    const knuckles = between(fingers.index[0], fingers.middle[0])
    return {
      t: f.t,
      forearm: across(arm, wrist),
      hand: across(wrist, knuckles),
      thumb: across(fingers.thumb[1], fingers.thumb[3]),
    }
  })
  const strings = [1280, 1350].map((t) => seen.find((f) => f.t === t))
  const turned = Object.fromEntries(
    ['forearm', 'hand', 'thumb'].map((k) => [
      k,
      Math.round(strings[1][k] - strings[0][k]),
    ]),
  )
  assert.ok(
    turned.hand >= 10 && turned.hand < 26 && turned.thumb >= 13,
    `${spec.id} a strum turns ${JSON.stringify(turned)} degrees in view`,
  )
  // The forearm turns about an elbow that rests on the body, from one end of the
  // stroke to the other.
  turned.forearm = Math.round(span(seen.map((f) => f.forearm)))
  assert.ok(
    turned.forearm > 3 && turned.forearm < turned.hand,
    `${spec.id} the forearm turns ${turned.forearm} degrees in a strum`,
  )
  const [arm, hand] = ['forearm', 'hand'].map((k) => {
    // Once the pick is past the last string.
    const round = seen.filter((f) => f.t > 1350 && f.t < 1500)
    return round.reduce((a, b) => (b[k] > a[k] ? b : a)).t
  })
  assert.ok(
    Math.abs(hand - arm) < 34,
    `${spec.id} the hand turns round ${hand - arm} ms after the arm`,
  )

  // Repeated notes are one continuous swing. In a filmed run of downstrokes the
  // pick spends 22 percent of its time below a quarter of its top speed, and a pure
  // sine 16. So the hand turns round between two notes and does not stop there.
  const swift = (list) =>
    list.slice(4).map((f, i) => ({
      t: f.t - 8,
      v: distance(f.fingers.index[3], list[i].fingers.index[3]) / 16,
    }))
  let still = 0
  for (const [directions, step, least] of [
    [['down', 'up'], 150, 0.33],
    [['down', 'up'], 220, 0.36],
    [['down', 'up'], 290, 0.38],
    [['down'], 220, 0.3],
    [['down'], 290, 0.3],
  ]) {
    const notes = Array.from({ length: 9 }, (_, i) => [
      { ...pluck(3), direction: directions[i % directions.length] },
    ])
    const speed = swift(
      frames(line(notes, step), 400 + 3 * step, 400 + 7 * step),
    ).map((f) => f.v)
    const top = Math.max(...speed)
    const part = speed.filter((v) => v < top / 4).length / speed.length
    still = Math.max(still, part)
    assert.ok(
      part < least,
      `${spec.id} ${directions} every ${step} ms: hardly moves for ${part} of the time`,
    )
  }
  // In single notes the hand rocks. Seen in films of four players, the big knuckles
  // go about half as far as the tip of the thumb and those of the little finger less,
  // while the wrist stays. The end joints of thumb and index give as the string pushes.
  const picks = frames(
    line(
      Array.from({ length: 12 }, (_, i) => [
        { ...pluck(3), direction: i % 2 ? 'up' : 'down' },
      ]),
      150,
    ),
    1000,
    1900,
    5,
  )
  const goes = (at) => {
    const [tip, other] = [(f) => f.fingers.thumb[3], at].map((of) => {
      const list = picks.map((f) => of(f)[0])
      const mean = list.reduce((a, b) => a + b, 0) / list.length
      return list.map((v) => v - mean)
    })
    return dot(tip, other) / dot(tip, tip)
  }
  const rock = [
    (f) => f.fingers.middle[0],
    (f) => f.fingers.pinky[0],
    (f) => f.wrist,
  ].map(goes)
  assert.ok(
    rock[0] > 0.3 &&
      rock[0] < 0.6 &&
      rock[1] < rock[0] &&
      Math.abs(rock[2]) < 0.2,
    `${spec.id} knuckles, little finger and wrist go ${rock} of the way of the pick`,
  )
  const yields = [(f) => f.turns.thumb.thumbIp, (f) => f.turns.index.dip].map(
    (of) => span(picks.map(of)),
  )
  assert.ok(
    yields.every((turn) => turn > 4 && turn < 12),
    `${spec.id} the ends of thumb and index give ${yields} degrees under the pick`,
  )
  // The next stroke starts between this string and its neighbour, so the pick stops
  // there. On its way back over the string it lifts clear of it.
  let runs = 0
  let lifts = Infinity
  let draws = 0
  for (const directions of [['down'], ['down', 'up']])
    for (const step of [150, 220, 290, 420, 625]) {
      const notes = Array.from({ length: 6 }, (_, i) => [
        { ...pluck(3), direction: directions[i % directions.length] },
      ])
      for (const f of frames(
        line(notes, step),
        400 + 3 * step + 6,
        400 + 4 * step - 6,
        3,
      )) {
        const { wire, saddle, radius } = f.rows[3]
        const k = (f.blade.z - wire[2]) / (saddle[2] - wire[2])
        const past = Math.abs(f.blade.x - wire[0] - k * (saddle[0] - wire[0]))
        const up = f.blade.y - wire[1] - k * (saddle[1] - wire[1]) - radius
        runs = Math.max(runs, past)
        const late = 400 + 4 * step - f.t
        if (past < 1 && late > 30 && f.t > 430 + 3 * step)
          lifts = Math.min(lifts, up)
      }
      // Nor does it draw back just before the note, at any speed.
      for (const i of [3, 4]) {
        const side = notes[i][0].direction === 'up' ? -1 : 1
        const at = 400 + i * step
        const tips = frames(line(notes, step), at - 45, at - 1, 1).map(
          (f) => side * f.blade.x,
        )
        draws = Math.max(
          draws,
          ...tips.map((x, k) => Math.max(...tips.slice(0, k + 1)) - x),
        )
      }
    }
  assert.ok(
    runs < 8.5,
    `${spec.id} the pick runs ${runs} mm past a string that it plays again`,
  )
  assert.ok(
    draws < 0.4,
    `${spec.id} the pick draws back ${draws} mm before a repeated note`,
  )
  assert.ok(
    lifts > 2.5,
    `${spec.id} the pick comes back ${lifts} mm over a ringing string`,
  )

  // A strum is fastest on the strings. It comes in at speed, runs out past the last
  // one, and takes its time to stop.
  const run = frames(line(brush, 300), 850, 1260, 4)
  const rate = swift(run)
  const pace = (t) => rate.find((f) => Math.abs(f.t - t) < 3).v
  const [first, final] = [1000, 1110]
  const x = (t) => run.find((f) => Math.abs(f.t - t) < 3).fingers.index[3][0]
  const out = Math.max(...run.map((f) => f.fingers.index[3][0])) - x(final)
  const slows = [30, 60].map((t) => pace(final + t) / pace(final))
  const comes = pace(first - 30) / pace(first)
  assert.ok(out > 18, `${spec.id} a strum stops ${out} mm past the last string`)
  assert.ok(
    slows[0] > 0.6 && slows[1] > 0.25 && slows[1] < 0.8 && comes > 0.45,
    `${spec.id} a strum has ${comes} of its speed before the strings, and ${slows} after`,
  )

  // The elbow stays on the body through a strum. Every string is struck at one place
  // along its length, and the forearm slants across them, so that the elbow has to
  // follow the pick for about 30 of the 50 mm.
  const elbow = (list) =>
    Math.max(...list.flatMap((a) => list.map((b) => distance(a.arm, b.arm))))
  const leans = elbow(run.filter((f) => f.t >= first && f.t <= final))
  const rocks = elbow(run)
  assert.ok(
    leans < 38 && rocks < 48,
    `${spec.id} the elbow slides ${leans} mm over the strings and ${rocks} mm in all`,
  )

  // Fingers hang together at their tendons. A finger that waits beside one that
  // plucks turns at its big knuckle too, by a fifth to a half as much. In studies of
  // single finger movements the ring finger does so the most. The little finger moves
  // almost as one with a ring finger that plucks.
  const drags = {}
  for (const [from, to, string, least, most = 0.65] of [
    ['index', 'middle', 3, 0.2],
    ['middle', 'ring', 2, 0.2],
    ['ring', 'middle', 1, 0.2],
    ['ring', 'pinky', 1, 0.4, 0.9],
  ]) {
    const notes = Array.from({ length: 5 }, () => [pluck(string, from)])
    const list = frames(line(notes, 400), 1200, 1600)
    const [own, other] = [from, to].map((d) =>
      span(list.map((f) => f.turns[d].mcp)),
    )
    drags[`${from}-${to}`] = +(other / own).toFixed(2)
    assert.ok(
      other / own > least && other / own < most,
      `${spec.id} ${from} turns ${own} degrees at the knuckle and ${to} ${other}`,
    )
  }

  // Whatever is played, the fingertips keep their order across the hand from both
  // cameras. A hybrid finger that reaches under its neighbour may graze it.
  const tidy = {}
  for (const [style, notes, least] of [
    ['pick', picked, 0],
    ['hybrid', mixed, -1],
  ]) {
    for (const seed of [7, 777, 12345]) {
      const cues = passage(seed, notes)
      for (const f of frames(cues, 300, cues.at(-1).at - 200, 20))
        for (const [name, eye] of Object.entries(cameras))
          order(f.fingers, eye).forEach((room, k) => {
            const pair = ['middle and ring', 'ring and little'][k]
            assert.ok(
              room > least,
              `${spec.id} ${style} ${seed} ${pair} fingertips ${room} mm apart from ${name} at ${f.t}`,
            )
            tidy[style] = Math.min(tidy[style] ?? Infinity, room)
          })
    }
  }

  // A bare finger that lets go of its string goes on closing from the big knuckle.
  // It opens to wait only after that.
  const row = [pluck(3, 'index'), pluck(2, 'middle'), pluck(1, 'ring')]
  let opens = 0
  for (const step of [130, 190, 400]) {
    const sample = phrase(
      spec,
      line(
        [...row, ...row, ...row].map((x) => [x]),
        step,
      ),
    )
    for (let i = 3; i < 9; i++) {
      const { player } = row[i % 3]
      const knuckle = (age) => {
        const { o, rows } = sample(400 + i * step + age)
        return measure(perform({ ...o, hands: 'pick' }, rows, 'pick').right)[
          player
        ].mcp
      }
      for (let age = 10; age <= 60; age += 10) {
        const turn = knuckle(age) - knuckle(0)
        opens = Math.min(opens, turn)
        assert.ok(
          turn > -4.5,
          `${spec.id} the ${player} finger opens ${-turn} degrees ${age} ms after its note, ${step} ms apart`,
        )
      }
    }
  }

  // The hand rises for a thumb that rolls over all six strings one by one. The fingers
  // that wait go up with it and stay curved. They do not stretch to stay down.
  let curved = Infinity
  const roll = [6, 5, 4, 3, 2, 1].map((string, i) => ({
    at: 800 + 20 * i,
    actions: [pluck(string, 'thumb')],
    ...(i ? {} : { set: open }),
  }))
  for (const f of frames([...roll, { at: 1800 }], 500, 1100, 10))
    for (const digit of ['index', 'middle', 'ring']) {
      const { pip } = f.turns[digit]
      curved = Math.min(curved, pip)
      assert.ok(
        pip > 45,
        `${spec.id} ${digit} stretches to ${pip} degrees over a roll at ${f.t}`,
      )
    }

  // In a free stroke the big knuckle closes too, and the middle joint does not do it
  // all: from the start of the pull to the end of the follow-through the knuckle makes
  // about a third of the way of the tip in film. A finger that hooks the string opens it.
  const carried = {}
  for (const [player, string, least] of [
    ['index', 3, 0.12],
    ['middle', 2, 0.2],
    ['ring', 1, 0],
  ]) {
    const notes = [
      [pluck(5, 'thumb')],
      [pluck(string, player)],
      [pluck(5, 'thumb')],
    ]
    const list = frames(line(notes, 600), 972, 1120, 4)
    const across = (f) => f.fingers[player][3][0]
    const end = list.reduce((a, b) => (across(b) < across(a) ? b : a))
    const ways = ['mcp', 'pip', 'dip'].map(
      (name, j) =>
        (end.turns[player][name] - list[0].turns[player][name]) *
        Math.hypot(
          ...end.fingers[player][j].map(
            (v, k) => v - end.fingers[player][3][k],
          ),
        ),
    )
    const share = ways[0] / ways.reduce((sum, way) => sum + way, 0)
    carried[player] = +share.toFixed(2)
    assert.ok(
      share > least,
      `${spec.id} the big knuckle makes ${share} of the stroke of the ${player}`,
    )
  }

  // Seen along the strings, the finger ends its stroke short of the thumb, so the two
  // do not seem to pinch. Beside a thumb on the next string there is less room.
  let short = Infinity
  for (const song of songs.filter((song) => song.style === 'fingerstyle'))
    for (const f of frames(song.cues, 500, 15000, 20)) {
      const now = f.o.strokes.filter(
        (h) => h.player !== 'thumb' && h.age > 20 && h.age < 160,
      )
      for (const { player, age } of now) {
        const [x, y] = [0, 1].map(
          (k) => f.fingers[player][3][k] - f.fingers.thumb[3][k],
        )
        short = Math.min(short, Math.hypot(x, y))
        assert.ok(
          Math.hypot(x, y) > 8,
          `${spec.id} ${song.id} ${player} ends ${Math.hypot(x, y)} mm from the thumb at ${f.t}, ${age} ms after its note`,
        )
      }
    }

  // A pinch can clear the 20 ms sweep above and still close too far
  // between two samples. Inspect the whole observed crossing at 1 ms.
  const pinchFixture = songs.find((s) => s.id === 'greensleeves')
  for (const { fingers, t } of frames(pinchFixture.cues, 6385, 6404, 1)) {
    const a = fingers.thumb[3], b = fingers.index[3]
    const room = Math.hypot(a[0] - b[0], a[1] - b[1])
    assert.ok(room > 8, spec.id + ' pinch at ' + t + ' ms, ' + room + ' mm')
  }

  // While only the fingers play, the thumb that waits goes along with the hand. In film
  // its tip moves about 5 mm against the knuckles in half a second, and never less than 3.
  const thumbs = (() => {
    const notes = Array.from({ length: 12 }, (_, i) => [
      pluck([3, 2, 1, 2][i % 4], ['index', 'middle', 'ring', 'middle'][i % 4]),
    ])
    const list = frames(line(notes, 250), 1500, 3000, 20)
    let least = Infinity
    for (let i = 25; i < list.length; i++) {
      const tips = list.slice(i - 25, i + 1).map((f) => f.fingers.thumb[3])
      least = Math.min(
        least,
        Math.hypot(...[0, 1, 2].map((k) => span(tips.map((p) => p[k])))),
      )
    }
    assert.ok(
      least > 2.5,
      `${spec.id} the thumb stands still while the fingers play: ${least} mm`,
    )
    return least
  })()

  // While only the thumb plays, the fingers that wait give a little with every bass
  // note. In film the quietest half seconds still have 4 degrees and 5 mm.
  const calm = { turn: Infinity, way: Infinity }
  for (const strings of [
    [5, 4],
    [6, 4],
    [5, 5],
  ]) {
    const notes = Array.from({ length: 8 }, (_, i) => [
      pluck(strings[i % 2], 'thumb'),
    ])
    const list = frames(line(notes, 500), 2000, 3500, 20)
    for (let i = 25; i < list.length; i += 5)
      for (const digit of ['index', 'middle', 'ring']) {
        const part = list.slice(i - 25, i + 1)
        const turn = span(part.map((f) => f.turns[digit].pip))
        const way = Math.hypot(
          ...[0, 1, 2].map((k) =>
            span(part.map((f) => f.fingers[digit][3][k])),
          ),
        )
        calm.turn = Math.min(calm.turn, turn)
        calm.way = Math.min(calm.way, way)
        assert.ok(
          turn > 2 && way > 3,
          `${spec.id} the ${digit} stands still under the thumb: ${turn} degrees, ${way} mm`,
        )
      }
  }

  // A thumb that plays the same string again keeps its shape in between. Its knuckle
  // does not straighten and fold while the tip stays where it is.
  let saws = 0
  for (const string of [6, 5, 4])
    for (const step of [450, 900, 1800]) {
      const list = frames(
        line(
          Array.from({ length: 4 }, () => [pluck(string, 'thumb')]),
          step,
        ),
        400 + 2 * step + 100,
        400 + 3 * step - 60,
        16,
      ).map((f) => f.fingers.thumb)
      for (let i = 4; i < list.length; i++) {
        const [knuckle, tip] = [1, 3].map((k) =>
          distance(list[i][k], list[i - 4][k]),
        )
        saws = Math.max(saws, knuckle - tip)
      }
    }
  assert.ok(
    saws < 5,
    `${spec.id} the base of the thumb moves ${saws} mm more than its tip`,
  )

  // Beside a pick it closes into the open space under the palm in the same way.
  let opened = 0
  for (const [player, string] of [
    ['middle', 3],
    ['middle', 2],
    ['ring', 2],
    ['ring', 1],
  ])
    for (const step of [130, 190, 400]) {
      const notes = [0, 1, 2, 3].flatMap((i) => [
        [pluck(i % 2 ? 5 : 4)],
        [pluck(string, player)],
      ])
      const sample = phrase(spec, line(notes, step))
      const knuckle = (age) => {
        const { o, rows } = sample(400 + 3 * step + age)
        return measure(perform({ ...o, hands: 'pick' }, rows, 'pick').right)[
          player
        ].mcp
      }
      for (let age = 10; age <= 60; age += 10) {
        const turn = knuckle(age) - knuckle(0)
        opened = Math.min(opened, turn)
        assert.ok(
          turn > -5,
          `${spec.id} hybrid ${player} opens ${-turn} degrees ${age} ms after its note on ${string}, ${step} ms apart`,
        )
      }
    }

  // Once its string is gone the middle finger curls into the palm below the index,
  // with air between the two. A ring finger that plays right then needs the space.
  let air = Infinity
  const links = ({ index, middle }) => {
    let gap = Infinity
    const point = ([, , a, b], k) => a.map((v, n) => v + ((b[n] - v) * k) / 8)
    for (let i = 0; i <= 8; i++)
      for (let k = 0; k <= 8; k++)
        gap = Math.min(gap, distance(point(middle, i), point(index, k)))
    return gap
  }
  for (const seed of [7, 777, 12345, 2371]) {
    const cues = passage(seed, mixed)
    for (const f of frames(cues, 400, cues.at(-1).at - 200, 10)) {
      const ages = (name) =>
        f.o.strokes.filter((h) => h.player === name).map((h) => h.age)
      const age = Math.min(...ages('middle').filter((v) => v >= 0))
      if (!(age >= 40 && age <= 140)) continue
      if (ages('middle').some((v) => v < 0 && v > -100)) continue
      if (
        ages('ring').some((v) => Math.abs(v - age) > 30 && v > -160 && v < 150)
      )
        continue
      const gap = links(f.fingers)
      air = Math.min(air, gap)
      assert.ok(
        gap > 18.5,
        `${spec.id} ${seed} middle finger ${gap} mm from the index ${age} ms after its note at ${f.t}`,
      )
    }
  }

  // In between, the free fingers wait low beside the pick, near the string they play
  // next, and not fanned out over the pickguard.
  const waited = {}
  for (const seed of [7, 777, 12345]) {
    const cues = passage(seed, mixed)
    for (const f of frames(cues, 400, cues.at(-1).at - 200, 20))
      for (const [name, home] of [
        ['middle', 2],
        ['ring', 1],
      ]) {
        const own = f.o.strokes.filter((h) => h.player === name)
        if (own.some((h) => h.age > -140 && h.age < 300)) continue
        const next = own.findLast((h) => h.age < 0)?.string ?? home
        const { wire, saddle } = f.rows[6 - next]
        const tip = f.fingers[name][3]
        const k = (tip[2] - wire[2]) / (saddle[2] - wire[2])
        const [x, y] = [0, 1].map(
          (n) => tip[n] - wire[n] - k * (saddle[n] - wire[n]),
        )
        ;(waited[name] ??= []).push([x, y])
      }
  }
  const hover = Object.entries(waited).map(([name, list]) => {
    const [out, up] = [0, 1].map((n) => middleOf(list.map((p) => p[n])))
    const most = { middle: [8, 13], ring: [12, 14] }[name]
    assert.ok(
      out < most[0] && up < most[1],
      `${spec.id} ${name} waits ${out} mm outside its string and ${up} mm above it`,
    )
    return `${Math.round(out)}/${Math.round(up)}`
  })

  // So do those of a bare hand while each finger plays its own string, whichever
  // comes first.
  const own = [pluck(3, 'index'), pluck(2, 'middle'), pluck(1, 'ring')]
  for (const turn of ['012', '021', '102', '120', '201', '210']) {
    const notes = Array.from({ length: 9 }, (_, i) => [own[turn[i % 3]]])
    for (const step of [130, 190])
      for (const f of frames(line(notes, step), 600, 400 + 9 * step, 20))
        for (const [name, eye] of Object.entries(cameras))
          order(f.fingers, eye).forEach((room, k) => {
            const pair = ['middle and ring', 'ring and little'][k]
            assert.ok(
              room > 0,
              `${spec.id} bare ${turn} ${pair} fingertips ${room} mm apart from ${name} at ${f.t}`,
            )
            tidy.bare = Math.min(tidy.bare ?? Infinity, room)
          })
  }

  // No finger passes lower than the top of the pickup switch within 3 mm around
  // it, measured on the skin that is drawn.
  let clear = Infinity
  if (spec.id === 'electric') {
    const [left, right, front, back, top] = [72.3, 79.7, 553.5, 562.5, 27.7]
    const hands = new Hands()
    const { id, n } = anatomy()
    for (const notes of [picked, mixed])
      for (const seed of [7, 777]) {
        const cues = passage(seed, notes)
        const sample = phrase(spec, cues)
        for (let t = 300; t < cues.at(-1).at - 200; t += 40) {
          const { o, rows } = sample(t)
          hands.update({ ...o, hands: 'pick' }, rows)
          const skin = hands.right.geometry.attributes.position.array
          for (let i = 0; i < n; i++) {
            // Fingers only, from the index on.
            if (id[4 * i] < 5) continue
            const [x, y, z] = [skin[3 * i], skin[3 * i + 1], -skin[3 * i + 2]]
            const aside = Math.max(0, left - x, x - right)
            const beyond = Math.max(0, front - z, z - back)
            if (Math.hypot(aside, beyond) > 3) continue
            clear = Math.min(clear, y - top)
          }
          assert.ok(
            clear > 0,
            `${spec.id} skin ${clear} mm over the top of the switch at ${t}`,
          )
        }
      }
  }

  // Bare fingers point well across the strings, so that they step aside from
  // each other in view.
  const chord = [pluck(5, 'thumb'), pluck(3, 'index'), pluck(2, 'middle')]
  const point = middleOf(
    frames(line([chord, chord, chord], 500), 400, 1600, 20).map(({ fingers }) =>
      across(...fingers.index),
    ),
  )
  assert.ok(
    point > 45 && point < 70,
    `${spec.id} the index points ${point} across`,
  )

  console.log(spec.id, 'pick motion', {
    idle: Object.values(idle)
      .map((l) => l.map(Math.round).join('/'))
      .join(' '),
    rests: `${rests.out.map((v) => v.toFixed(1)).join('..')}/${rests.up.toFixed(1)}`,
    hump: Math.round(hump),
    bend: [Math.min(...bend), Math.max(...bend)].map(Math.round).join('..'),
    over: +over.toFixed(0),
    turned: Object.values(turned).join('/'),
    lag: hand - arm,
    gives: `${least.wrist.toFixed(1)} mm ${least.roll.toFixed(1)}`,
    jolt: +jolt.toFixed(3),
    point: +point.toFixed(0),
    still: +still.toFixed(2),
    strum:
      [comes, ...slows].map((v) => +v.toFixed(2)).join('/') +
      ' ' +
      out.toFixed(0),
    elbow: [leans, rocks].map(Math.round).join('/'),
    retreat: Math.max(...retreat).toFixed(1),
    clench: clench.map(Math.round).join('/'),
    loosens: +loosens.toFixed(1),
    bundle: bundle.join('/'),
    lumps: lumps.join('/'),
    drags: Object.values(drags).join('/'),
    order: Object.values(tidy)
      .map((v) => +v.toFixed(1))
      .join('/'),
    clear: +clear.toFixed(1),
    landing,
    stance,
    sway: +sway.toFixed(1),
    wrist: +travel.wrist.toFixed(1),
    pick: +travel.pick.toFixed(1),
    opens: +opens.toFixed(1),
    opened: +opened.toFixed(1),
    air: +air.toFixed(1),
    hover: hover.join(' '),
    saws: +saws.toFixed(1),
    runs: +runs.toFixed(1),
    lifts: +lifts.toFixed(1),
    draws: +draws.toFixed(2),
    calm: `${calm.turn.toFixed(1)}/${calm.way.toFixed(1)}`,
    thumbs: +thumbs.toFixed(1),
    short: +short.toFixed(1),
    carried: Object.values(carried).join('/'),
    curved: +curved.toFixed(0),
    rock: rock.map((v) => +v.toFixed(2)).join('/'),
    yields: yields.map((v) => v.toFixed(1)).join('/'),
  })
}
