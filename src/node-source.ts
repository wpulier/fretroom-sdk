import * as T from 'three/webgpu'

// Three r187 probes each setter in NodeMaterial.copy. Hide the deprecated
// range accessor while preserving both current thickness fields on the source.
export function nodeSource(base: T.MeshStandardMaterial) {
  return Object.create(base, {
    iridescenceThicknessRange: { value: undefined },
  })
}
