// The inline hand meshes are binary. Avoid allocating intermediate arrays of characters.
export function decodeHand(url: string) {
  const data = url.slice(url.indexOf(',') + 1)
  const native = (
    Uint8Array as typeof Uint8Array & {
      fromBase64?: (value: string) => Uint8Array<ArrayBuffer>
    }
  ).fromBase64
  if (native) return native(data)
  const text = atob(data)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}
