// Test-only entry into the same authoring, score, transport and mixer modules
// used by the SDK. Intercept requests in Chromium. No server ever sees a take.
import { build } from 'vite'
import { chromium } from 'playwright'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
export const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
export const trials = {
  A: ['legacy', false],
  B: ['hybrid', false],
  C: ['legacy', true],
  D: ['hybrid', true],
  Samples: ['samples', true],
  Physical: ['physical', true],
}
export async function studio(root = '.') {
  root = resolve(root)
  const entry = resolve(root, 'src/audio-lab-entry.ts')
  const profile = existsSync(resolve(root, 'src/interpret.ts'))
  const result = await build({
    configFile: false,
    root,
    publicDir: false,
    logLevel: 'error',
    plugins: [
      {
        name: 'private-audio-entry',
        resolveId: (id) => (id === entry ? entry : null),
        load: (id) =>
          id === entry
            ? [
                "export {cachedPluckContacts} from './hands.ts'",
                "export {resolveMusic} from './authoring.ts'",
                "export {score,scheduleAudio,transport} from './score.ts'",
                "export {initial,patchState} from './program.ts'",
                "export {Sound} from './sound.ts'",
                profile
                  ? "export {performanceProfile} from './interpret.ts'"
                  : 'export const performanceProfile={}',
              ].join('\n')
            : null,
      },
    ],
    build: {
      write: false,
      lib: { entry, formats: ['es'], fileName: 'review' },
      rollupOptions: { output: { codeSplitting: false } },
    },
  })
  const code = result[0].output[0].code
  const browser = await chromium.launch({
    ...(process.env.CHROME
      ? { executablePath: process.env.CHROME }
      : { channel: 'chrome' }),
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'],
  })
  try {
    const page = await browser.newPage()
    await page.route('**/*', (r) => {
      const url = new URL(r.request().url())
      if (url.origin !== 'http://127.0.0.1') return r.abort()
      if (url.pathname === '/')
        return r.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><title>Fretroom private render</title>',
        })
      if (url.pathname === '/review.js')
        return r.fulfill({ contentType: 'text/javascript', body: code })
      if (/^\/audio\/[a-z0-9-]+\.mp3$/.test(url.pathname))
        return r.fulfill({
          path: root + '/public' + url.pathname,
          contentType: 'audio/mpeg',
        })
      return r.abort()
    })
    await page.goto('http://127.0.0.1/')
    const read = (file) =>
      JSON.parse(readFileSync(resolve(root, 'public', file)))
    const index = read('audio/index.json')
    await page.evaluate(
      async (args) => {
        window.lab = { ...args, ...(await import('/review.js')) }
        window.lab.defaults = { ...window.lab.performanceProfile }
      },
      {
        index,
        specs: {
          acoustic: read('models/acoustic.json'),
          electric: read('models/electric.json'),
        },
      },
    )
    async function render(input, trial = 'D', options = {}) {
      const mode = trials[trial]
      if (trial !== 'Frozen' && (!mode || (!profile && trial !== 'A')))
        throw Error('Unknown or unavailable trial ' + trial)
      const report = await page.evaluate(
        async ({ input, mode, options }) => {
          const {
            initial,
            score,
            patchState,
            resolveMusic,
            Sound,
            scheduleAudio,
            transport,
            index,
            specs,
            performanceProfile,
          } = lab
          if (mode) {
            ;[performanceProfile.instrument, performanceProfile.interpret] =
              mode
          } else Object.assign(performanceProfile, lab.defaults)
          const raw = Array.isArray(input) ? input : input.cues
          const music =
            typeof input === 'string'
              ? { kind: 'textTab', text: input }
              : (input.music ?? input)
          const r = raw ? null : resolveMusic(music)
          if (r && !r.ok)
            throw Error('Import failed ' + JSON.stringify(r.issues))
          // An experiment is confined to the private render. Resolve all
          // explicit choices first, then adjust only unmarked dynamics.
          if (options.model) {
            if (raw || options.live)
              throw Error('Offline ordinary TAB required')
            const model = options.model
            const byTime = new Map(
              r.arrangement.events.map((e) => [e.performedAt ?? e.at, e]),
            )
            for (const cue of r.arrangement.cues) {
              const e = byTime.get(cue.at)
              if (!e || e.input.velocity !== undefined) continue
              for (const n of e.notes) {
                const t = e.performance.strings[n.string]
                if (!t || n.velocity !== undefined) continue
                const features = [
                  1,
                  +(t.role === 'melody'),
                  +(t.role === 'bass'),
                  t.tension,
                  +!!t.repetition,
                  +Number.isInteger(e.beat),
                  Math.min(2, e.duration / e.beatMs),
                  t.velocity,
                ]
                const delta = features.reduce(
                  (sum, x, i) => sum + x * model[i],
                  0,
                )
                const level = Math.min(
                  0.98,
                  Math.max(
                    0.2,
                    t.velocity + Math.min(0.13, Math.max(-0.13, delta)),
                  ),
                )
                for (const a of cue.actions ?? []) {
                  if (
                    a.type === 'strum' &&
                    a.velocities &&
                    a.strings.includes(n.string)
                  )
                    a.velocities[n.string] = level
                  if (a.string === n.string && a.type !== 'mute')
                    a.velocity = level
                }
                t.velocity = level
              }
            }
          }
          const cues = raw ?? r.arrangement.cues
          const instrument =
            input.guitar ??
            cues[0].set?.instrument ??
            music.instrument ??
            'acoustic'
          const base = patchState(
            initial(),
            { instrument, hands: 'both' },
            specs,
          )
          const seq = score(
            base,
            cues,
            specs,
            lab.cachedPluckContacts,
            false,
            r?.arrangement.events,
          )
          const movement = seq.timeline?.().actions
          const strikes = new Map(
            movement?.flatMap((m) =>
              m.strikes.map((v) => [v.at + '/' + v.string, v]),
            ),
          )
          if (!seq.voices.length) throw Error('No audible attacks')
          const speed = options.speed ?? 1,
            start = options.from ?? 0
          const frames = Math.ceil(((seq.duration - start) / speed + 2000) * 48)
          const ctx = options.live
            ? new AudioContext({ sampleRate: 48000 })
            : new OfflineAudioContext(2, frames, 48000)
          const bank = new Sound(index, () => {
            throw Error('Audio failure')
          })
          bank.attach(ctx, ctx.destination)
          await Promise.all(
            seq.voices.map((v) =>
              bank.load(
                v.kind,
                v.s,
                v.recording ?? v.f,
                ctx,
                v.release?.intensity ?? v.velocity,
                v.take,
              ),
            ),
          )
          if (options.string)
            seq.voices = seq.voices.filter((v) => v.s === options.string)
          const voices = seq.voices.map((v) => ({
            s: v.s,
            f: v.f,
            at: v.at,
            end: strikes.get(v.at + '/' + v.s)?.end ?? v.end,
            remaining: v.remaining ?? 0,
            phase: v.phase,
            intent: strikes.get(v.at + '/' + v.s)?.intent,
            player: v.player,
            direction: v.direction,
            strokeSpeed: v.speed,
            unloadMs: v.unload,
            path: strikes.get(v.at + '/' + v.s)?.path,
            type: v.type,
            velocity: v.velocity,
            midi: seq.sample(v.at).tuning[6 - v.s] + v.f,
            sample: bank.sample(
              v.kind,
              v.s,
              v.recording ?? v.f,
              v.release?.intensity ?? v.velocity,
              v.take,
            ).file,
          }))
          let audio, live
          if (options.live) {
            await ctx.resume()
            const url = URL.createObjectURL(
              new Blob(
                [
                  'registerProcessor("capture",class extends AudioWorkletProcessor { process([channels]){this.port.postMessage([currentFrame,channels.length?channels:[new Float32Array(128)]]);return true} })',
                ],
                { type: 'text/javascript' },
              ),
            )
            await ctx.audioWorklet.addModule(url)
            URL.revokeObjectURL(url)
            const capture = new AudioWorkletNode(ctx, 'capture')
            // Preserve stereo and measure every render quantum, even digital silence.
            bank.output.connect(capture).connect(ctx.destination)
            const chunks = []
            capture.port.onmessage = (event) => chunks.push(event.data)
            const scheduled = []
            const note = bank.note.bind(bank)
            bank.note = (...args) => {
              const voice = note(...args)
              if (voice)
                scheduled.push({
                  string: args[1],
                  start: args[4],
                  leadMs: (args[4] - ctx.currentTime) * 1000,
                })
              return voice
            }
            const player = transport(seq, {
              sound: bank,
              progressive: true,
              claim() {},
              guard() {},
              render() {},
            })
            player.speed(speed)
            const finished = new Promise((done) => player.onEnd(done))
            await player.play(start)
            await finished
            if (!scheduled.length)
              throw Error('No scheduled attacks in live capture')
            const expected = seq.voices.filter((v) => v.end > start)
            const origin = Math.round(
              (scheduled[0].start -
                Math.max(0, expected[0].at - start) / speed / 1000) *
                48000,
            )
            // A wall-clock sleep can end before the audio thread delivers
            // the complete tail under load. Wait for the actual last block.
            const deadline = performance.now() + 10000
            while (
              (chunks.at(-1)?.[0] ?? -1) < origin + frames &&
              performance.now() < deadline
            )
              await new Promise((done) => setTimeout(done, 10))
            if (!chunks.length) throw Error('No audio quanta delivered')
            live = {
              expected: expected.length,
              scheduled: scheduled.map((v, i) => ({
                string: v.string,
                leadMs: v.leadMs,
                atMs: v.start * 1000 - origin / 48,
                errorMs: expected[i]
                  ? v.start * 1000 -
                    origin / 48 -
                    Math.max(0, expected[i].at - start) / speed
                  : null,
              })),
              gaps: 0,
              discontinuities: [],
            }
            // Web Audio delivers ordered quanta on one MessagePort. A late
            // clock update can repeat currentFrame, then catch up. Writing
            // at those stamps would overwrite samples and manufacture holes.
            // Preserve delivery order and audit the clock separately.
            audio = ctx.createBuffer(2, frames, 48000)
            // During pre-roll a worklet may be constructed several blocks
            // before its first pull. Anchor only to the silent lead-in.
            let frame = chunks[0][0]
            let leadFrames = 0
            for (const [when, channels] of chunks) {
              if (when >= origin) break
              frame = Math.max(frame, when - leadFrames)
              leadFrames += channels[0].length
            }
            live.prerollCorrectionFrames = frame - chunks[0][0]
            live.missingStartFrames = Math.max(0, frame - origin)
            let previousDelta = 0
            for (const [when, channels] of chunks) {
              const offset = frame - origin
              const delta = when - frame
              if (delta !== previousDelta) {
                live.discontinuities.push({
                  atMs: offset / 48,
                  deltaFrames: delta,
                })
                if (offset >= 0 && delta > 0 && previousDelta <= 0) live.gaps++
                previousDelta = delta
              }
              frame += channels[0].length
              if (offset >= frames || offset + channels[0].length <= 0) continue
              for (let c = 0; c < 2; c++)
                audio.copyToChannel(
                  (channels[c] ?? channels[0]).subarray(Math.max(0, -offset)),
                  c,
                  Math.max(0, offset),
                )
            }
            live.missingEndFrames = Math.max(0, origin + frames - frame)
            if (
              live.missingStartFrames ||
              live.missingEndFrames ||
              previousDelta !== 0
            )
              live.gaps++
            await ctx.close()
          } else {
            scheduleAudio(bank, seq, start, seq.duration, 0, speed)
            audio = await ctx.startRendering()
          }
          window.rendered = audio
          return {
            voices,
            frames,
            durationMs: seq.duration,
            authoredCues: !!raw,
            live,
          }
        },
        { input, mode, options },
      )
      // Transfer in bounded chunks to avoid a whole take as one CDP message.
      const data = Buffer.alloc(report.frames * 8)
      for (let first = 0; first < report.frames; first += 240000) {
        const chunk = await page.evaluate((first) => {
          const n = Math.min(240000, rendered.length - first)
          const x = new Float32Array(n * 2)
          for (let c = 0; c < 2; c++) {
            const y = rendered.getChannelData(c)
            for (let i = 0; i < n; i++) x[i * 2 + c] = y[first + i]
          }
          const bytes = new Uint8Array(x.buffer)
          let s = ''
          for (let i = 0; i < bytes.length; i += 16384)
            s += String.fromCharCode(...bytes.subarray(i, i + 16384))
          return btoa(s)
        }, first)
        Buffer.from(chunk, 'base64').copy(data, first * 8)
      }
      return {
        report: {
          ...report,
          engine: hash(code),
          bank: hash(JSON.stringify(index)),
          pcm: hash(data),
        },
        data,
      }
    }
    return { render, page, close: () => browser.close() }
  } catch (error) {
    await browser.close()
    throw error
  }
}
