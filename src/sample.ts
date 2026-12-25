import * as T from 'three/webgpu'
import { texture } from 'three/tsl'

// Under WebGL every node that `texture` makes brings a uniform of its own up to
// date for each object that is drawn. A soft shadow takes dozens of samples, so
// they all come from one node for each map.
const nodes = new WeakMap<T.Texture, T.TextureNode>()
/** Looks a place up in a map. */
export function sample(map: T.Texture, at: T.Node<'vec2'>): T.TextureNode {
  let node = nodes.get(map)
  if (!node) nodes.set(map, (node = texture(map) as unknown as T.TextureNode))
  return node.sample(at) as unknown as T.TextureNode
}
