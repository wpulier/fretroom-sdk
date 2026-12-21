// Executed inside the external host. Use only the package's public entry and
// the host's single copy of Three. No internal Fretroom modules are available.
export async function hostCheck() {
  const T = await import('three/webgpu')
  const { createInstrument } = await import('@fretroom/guitar/three')
  const host = window.study
  const { scene, renderer, light, camera } = host
  const result = []
  const require = (condition, why) => {
    if (!condition) throw Error(why)
  }
  for (const model of ['electric', 'acoustic']) {
    await host.choose(model)
    // Measure the posed hands after projection, including the wrist at
    // the near end of the neck. A valid world pose can still be cropped.
    let compositions = 0
    for (const [i, text] of host.requests.entries()) {
      host.run(text)
      for (const view of ['lead', 'neck', 'tap', 'seated', 'stage']) {
        host.shot(view)
        const pose = host.frame(i === 2 ? 260 : 1030)
        for (const hand of [pose.pick, pose.fret]) {
          const joints = [hand.wrist, ...Object.values(hand.fingers).flat()]
          for (const joint of joints) {
            const v = new T.Vector3(...joint)
              .applyMatrix4(host.instrument.root.matrixWorld)
              .project(camera)
            require(
              Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95 && Math.abs(v.z) <= 1,
              [model, text, view, 'hand outside frame', v.toArray()].join(' '),
            )
          }
        }
        compositions++
      }
    }
    host.run(host.requests[3])
    host.shot('fret')
    const still = host.instrument,
      original = host.frame(1000)
    const root = still.root
    const parent = new T.Group(),
      other = new T.Group()
    scene.add(parent, other)
    parent.rotation.set(0.21, -0.03, 0.12)
    parent.scale.set(1.1, 0.94, 0.83)
    parent.position.set(10, 16, -21)
    other.rotation.set(-0.04, 0.14, 0.02)
    other.position.set(-45, 1, 4)
    parent.add(root)
    const moving = await createInstrument({ model, initial: { hands: 'fret' } })
    moving.root.scale.setScalar(0.71)
    other.add(moving.root)
    require(moving.root instanceof T.Group, 'Different Three instances')
    require(still.part('board') &&
      moving.part('board') !== still.part('board'), 'Board shared')
    require(moving.part('string.2').geometry !==
      still.part('string.2').geometry, 'String shared')
    const mark = new T.Object3D()
    mark.name = 'Label'
    moving.contact(2).add(mark)
    const fixed = moving.anchor(2, 2)
    moving.program([
      {
        at: 0,
        set: { frets: [null, null, null, null, 2, null], slides: { 2: 2 } },
      },
      { at: 500, caption: 'shift' },
      { at: 1000, set: { slides: { 2: 6 } } },
    ])
    let error = 0,
      samples = 0
    const ortho = new T.OrthographicCamera(-170, 170, 120, -120, 0.1, 3000)
    ortho.position.set(55, 340, 0)
    ortho.lookAt(0, 0, 120)
    for (const cam of [camera, ortho]) {
      for (const [w, h] of [
        [600, 450],
        [1080, 640],
      ]) {
        renderer.setSize(w, h, false)
        if (cam.isPerspectiveCamera) cam.aspect = w / h
        cam.updateProjectionMatrix()
        cam.updateMatrixWorld()
        const project = (p) =>
          p.project(cam).multiply(new T.Vector3(w / 2, -h / 2, 0))
        for (const t of [0, 250, 500, 750, 1000, 250]) {
          const report = moving.updateAt(t)
          require(Math.abs(report.strings[4].fret - (2 + (4 * t) / 1000)) <
            1e-6, 'Slide broken')
          const pad = new T.Vector3(...report.strings[4].pad)
          const wanted = pad
            .clone()
            .multiplyScalar(0.71)
            .applyMatrix4(other.matrix)
          const shown = mark.getWorldPosition(new T.Vector3())
          error = Math.max(error, project(shown).distanceTo(project(wanted)))
          require(moving.anchor(2, 2).distanceTo(fixed) <
            1e-6, 'Fret anchor drifted')
          if (t === 500) renderer.render(scene, cam)
          samples++
        }
      }
    }
    require(error < 1, 'Projection error ' + error)
    require(still.time === 1000, 'Shared clocks')
    require(JSON.stringify(still.updateAt(1000).fret) ===
      JSON.stringify(original.fret), 'Shared hands')
    const ring = () => still.updateAt(still.time).fret.fingers.ring[3][1]
    const down = ring()
    still.pose('fret', 'ring', { lift: 8 })
    const up = ring()
    still.release('fret', 'ring', 160)
    const mid = still.updateAt(1080).fret.fingers.ring[3][1]
    const rejoined = still.updateAt(1160).fret.fingers.ring[3][1]
    require(up - down > 6 &&
      up > mid &&
      mid > down &&
      Math.abs(rejoined - down) < 0.1, 'Finger release')
    moving.pose('fret', 'ring', { lift: 8 })
    moving.set({ hands: 'both' })
    moving.release('fret', 'ring', 0)
    require(moving.snapshot().rig.fret?.fingers?.ring?.lift ===
      undefined, 'Pose override baked into score')
    const inFlight = moving.prepareQuality()
    moving.destroy()
    await inFlight
    require(!moving.root.parent &&
      !moving.root.children.length, 'Late model resurrection')
    require(root.parent === parent &&
      light.parent === scene &&
      other.parent === scene, 'Removed host resources')
    scene.add(root)
    other.removeFromParent()
    parent.removeFromParent()
    window.dispatchEvent(new Event('resize'))
    host.frame(1000)
    renderer.render(scene, camera)
    result.push({ model, error, samples, down, up, mid, rejoined, compositions })
  }
  return result
}
