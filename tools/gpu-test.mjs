// Compare the actual GPU output to CPU deformation. Readback is test-only.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || /GPUValidationError/.test(m.text()))
      errors.push(m.text().slice(0, 250))
  })
  const base = process.env.LAB_URL || 'http://127.0.0.1:52746/'
  await page.route(base + 'gpu-check', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body:
        '<script type="importmap">' +
        JSON.stringify({
          imports: {
            three: './three/build/three.webgpu.js',
            'three/webgpu': './three/build/three.webgpu.js',
            'three/tsl': './three/build/three.tsl.js',
            'three/addons/': './three/examples/jsm/',
          },
        }) +
        '</script>',
    }),
  )
  await page.goto(base + 'gpu-check')
  const report = await page.evaluate(async () => {
    const T = await import('three/webgpu')
    const { createInstrument } = await import('./sdk/instrument.js')
    const { studies } = await import('./takes.js')
    const renderer = new T.WebGPURenderer({ antialias: false })
    renderer.setSize(320, 200)
    await renderer.init()
    // Buffer readback needs a render pass, but no canvas presentation. This
    // also works on headless adapters that cannot share swap-chain images.
    const target = new T.RenderTarget(320, 200)
    renderer.setRenderTarget(target)
    const device = renderer.backend.device
    if (!device) throw Error('This comparison needs WebGPU.')
    const scene = new T.Scene()
    const camera = new T.PerspectiveCamera(45, 1.6, 1, 5000)
    camera.position.set(0, 650, 550)
    camera.lookAt(0, 0, 350)
    scene.add(new T.AmbientLight(0xffffff, 1))
    const outputs = new Map(),
      copy = GPUCommandEncoder.prototype.copyBufferToBuffer
    GPUCommandEncoder.prototype.copyBufferToBuffer = function (...args) {
      const [src, offset, dest, , size] = args
      const read = outputs.get(dest)
      if (read) {
        copy.call(this, src, offset, read.buffer, 0, size)
        read.written = true
      }
      return copy.apply(this, args)
    }
    const data = []
    for (const model of ['acoustic', 'electric']) {
      const [gpu, cpu] = await Promise.all(
        [true, false].map((gpuHands) =>
          createInstrument({
            model,
            gpuHands,
            assets: '/sdk/',
            initial: { hands: 'both' },
          }),
        ),
      )
      scene.add(gpu.root)
      // A string that rings blurs over the length of one picture, if the host
      // says how long that is. Without it every picture is sharp.
      cpu.program(studies()[1].cues)
      const swings = (options) =>
        [500, 1260, 1800].flatMap((ms) =>
          cpu.updateAt(ms, options).strings.filter((s) => s.swing),
        ).length
      if (swings()) throw Error('A still picture is blurred')
      if (!swings({ shutter: 1000 / 60 })) throw Error('No string blur')
      for (const part of ['pick.skin', 'fret.skin']) {
        const skin = (g) => g.root.getObjectByName(part).geometry.attributes
        renderer.render(scene, camera)
        gpu.afterRender(renderer)
        await device.queue.onSubmittedWorkDone()
        const attrs = ['position', 'normal', 'color']
        const readers = attrs.map((name) => {
          const buffer = device.createBuffer({
            size: skin(cpu)[name].array.byteLength,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          })
          const read = { buffer, written: false }
          const dest = renderer.backend.get(skin(gpu)[name]).buffer
          if (!dest) throw Error('Missing ' + name + ' buffer')
          outputs.set(dest, read)
          return read
        })
        // The driver compiles beside the drawing. Until it is done the hand is
        // worked out on the CPU.
        gpu.program(studies()[1].cues)
        for (let i = 0; !readers.every((r) => r.written); i++) {
          if (i > 400) throw Error('No GPU dispatch for ' + part)
          await new Promise((r) => setTimeout(r, 25))
          gpu.updateAt(i % 2 ? 1800 : 3828)
        }
        const max = [0, 0, 0]
        let samples = 0
        for (const i of [1, 2, 3, 6]) {
          const take = studies()[i]
          readers.forEach((r) => {
            r.written = false
          })
          // Loading a take may already draw the hand that the first sample holds.
          for (const g of [cpu, gpu]) g.program(take.cues)
          for (const ms of part === 'fret.skin'
            ? [1260, 0, 500, 1800, 3828, 310]
            : [0, 500, 1260, 1800, 3828, 310]) {
            // A hand at rest takes a few pictures to settle.
            for (let i = 0; i < 8; i++) {
              const expected = cpu.updateAt(ms)
              const actual = gpu.updateAt(ms)
              if (JSON.stringify(expected) !== JSON.stringify(actual))
                throw Error('Different contact or joint reports')
            }
            // A held chord reuses the previous buffers. For those frames
            // compare the cached bytes too and require an initial dispatch.
            for (const [k, r] of readers.entries()) {
              if (
                part === 'fret.skin' &&
                !r.written &&
                samples > 0 &&
                !readers.some((a) => a.written)
              ) {
                const ref = skin(cpu)[attrs[k]].array
                for (let j = 0; j < ref.length; j++)
                  max[k] = Math.max(max[k], Math.abs(r.prev[j] - ref[j]))
                continue
              }
              if (!r.written)
                throw Error(
                  'No GPU dispatch for ' +
                    part +
                    ' ' +
                    attrs[k] +
                    ' sample ' +
                    samples,
                )
              await r.buffer.mapAsync(GPUMapMode.READ)
              const src = new Float32Array(r.buffer.getMappedRange()),
                ref = skin(cpu)[attrs[k]].array
              for (let j = 0; j < ref.length; j++)
                max[k] = Math.max(max[k], Math.abs(src[j] - ref[j]))
              if (part === 'fret.skin') r.prev = src.slice()
              r.buffer.unmap()
            }
            readers.forEach((r) => {
              r.written = false
            })
            samples++
          }
        }
        data.push({ model, part, max, samples })
        readers.forEach((r) => r.buffer.destroy())
        outputs.clear()
      }
      scene.remove(gpu.root)
      cpu.destroy()
      gpu.destroy()
    }
    GPUCommandEncoder.prototype.copyBufferToBuffer = copy
    target.dispose()
    renderer.dispose()
    return data
  })
  console.log(report)
  for (const r of report) {
    assert.equal(r.samples, 24)
    assert(
      r.max[0] < 0.001 && r.max[1] < 0.02 && r.max[2] < 0.00001,
      'GPU and CPU drift',
    )
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
