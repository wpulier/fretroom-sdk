import { zipSync } from 'fflate'
import { requireScore as check } from './score.js'
import { xml } from './xml.js'

const max = 8 * 1024 * 1024
const head = (b) => String.fromCharCode(...b.subarray(0, 4))
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const table = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = i & 1 ? (i >>> 1) ^ 0xedb88320 : i >>> 1
  return i
})
async function decode(bytes, method, size, expected) {
  let result = bytes
  if (method === 8) {
    const input = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream('deflate-raw'))
      .getReader()
    let at = 0
    result = new Uint8Array(size)
    try {
      while (true) {
        const { done, value } = await input.read()
        if (done) break
        check(
          at + value.length <= size,
          'Compressed score exceeds its declared size.',
        )
        result.set(value, at)
        at += value.length
      }
      check(at === size)
    } finally {
      await input.cancel().catch(() => {})
    }
  }
  check(result.length === size)
  let crc = -1
  for (const x of result) crc = table[(crc ^ x) & 255] ^ (crc >>> 8)
  check(
    (crc ^ -1) >>> 0 === expected,
    'Damaged score archive. Export the file again.',
  )
  return result
}

// Read the directory first. Only inflate the score and its manifest.
// Never hand the original ZIP or any embedded assets to a third-party parser.
export async function archive(b) {
  const v = view(b),
    u16 = (i) => v.getUint16(i, true),
    u32 = (i) => v.getUint32(i, true)
  let end = b.length - 22
  while (end >= 0 && end > b.length - 65558 && u32(end) !== 0x06054b50) end--
  check(
    end >= 0 &&
      u32(end) === 0x06054b50 &&
      end + 22 + u16(end + 20) === b.length,
    'Missing score directory.',
  )
  const count = u16(end + 10),
    start = u32(end + 16)
  check(
    !u32(end + 4) &&
      count === u16(end + 8) &&
      count <= 128 &&
      u32(end + 12) + start === end,
    'Unsupported or oversized archive directory.',
  )
  const files = new Map(),
    decoder = new TextDecoder('utf-8', { fatal: true })
  let p = start,
    total = 0
  for (let i = 0; i < count; i++) {
    check(p + 46 <= end && u32(p) === 0x02014b50)
    const flags = u16(p + 8),
      method = u16(p + 10),
      crc = u32(p + 16),
      packed = u32(p + 20),
      size = u32(p + 24),
      len = u16(p + 28),
      pos = u32(p + 42)
    const name = decoder.decode(b.subarray(p + 46, p + 46 + len))
    check(
      len &&
        len <= 512 &&
        !files.has(name) &&
        !/(^|\/)\.\.?(\/|$)|^[\\/]|[\\:\x00-\x1f]/.test(name),
      'Unsafe archive path.',
    )
    total += size
    check(
      total <= max * 2 && size <= max && size <= packed * 200 + 65536,
      'Compressed score exceeds the expansion budget.',
    )
    check(
      !(flags & 1) && (method === 0 || method === 8),
      'Encrypted or unsupported score archive.',
    )
    check(
      pos + 30 <= start &&
        u32(pos) === 0x04034b50 &&
        u16(pos + 6) === flags &&
        u16(pos + 8) === method &&
        u16(pos + 26) === len,
    )
    check(decoder.decode(b.subarray(pos + 30, pos + 30 + len)) === name)
    const offset = pos + 30 + len + u16(pos + 28)
    check(offset + packed <= start)
    files.set(name, () =>
      decode(b.subarray(offset, offset + packed), method, size, crc),
    )
    p += 46 + len + u16(p + 30) + u16(p + 32)
  }
  check(p === end)
  const gp = [...files.keys()].filter((n) =>
    /^(?:Content\/)?score\.gpif$/i.test(n),
  )
  const manifest = files.get('META-INF/container.xml')
  check(!(manifest && gp.length), 'Ambiguous score archive.')
  if (gp.length === 1) return guitarArchive(await files.get(gp[0])())
  check(manifest, 'Choose a Guitar Pro or compressed MusicXML score.')
  const container = xml(await manifest())
  const roots = container.children
    .find((n) => n.name === 'rootfiles')
    ?.children.filter((n) => n.name === 'rootfile')
  const name = roots?.[0]?.a['full-path']
  check(
    name && files.has(name) && /\.(xml|musicxml)$/i.test(name),
    'No MusicXML score in this archive.',
  )
  return { musicXML: await files.get(name)() }
}
function guitarArchive(bytes) {
  check(xml(bytes, true).name === 'GPIF', 'Missing Guitar Pro score.')
  return { gp: zipSync({ 'Content/score.gpif': bytes }, { level: 0 }) }
}

// Guitar Pro 6 has its own sector format. Both the compressed stream and
// each chained file are bounded before passing the isolated GPIF onward.
export function gpx(b) {
  if (head(b) === 'BCFZ') {
    const size = view(b).getUint32(4, true)
    check(
      size >= 4 && size <= max,
      'Guitar Pro archive exceeds the expansion budget.',
    )
    const out = new Uint8Array(size)
    let bit = 64,
      at = 0
    function bits(n, reverse = false) {
      check(bit + n <= b.length * 8, 'Truncated GPX archive.')
      let v = 0
      for (let j = 0; j < n; j++, bit++)
        v |= ((b[bit >> 3] >> (7 - (bit % 8))) & 1) << (reverse ? j : n - 1 - j)
      return v
    }
    while (at < size) {
      if (bits(1)) {
        const width = bits(4),
          distance = bits(width, true),
          len = Math.min(distance, bits(width, true))
        check(distance <= at && at + len <= size)
        out.copyWithin(at, at - distance, at - distance + len)
        at += len
      } else {
        const n = bits(2, true)
        check(at + n <= size, 'Invalid GPX decompressed size.')
        for (let i = 0; i < n; i++) out[at++] = bits(8)
      }
    }
    b = out
  }
  check(head(b) === 'BCFS')
  const data = b.subarray(4),
    v = view(data),
    u32 = (p) => v.getUint32(p, true)
  for (let at = 4096; at + 152 <= data.length; at += 4096) {
    if (
      u32(at) !== 2 ||
      new TextDecoder().decode(data.subarray(at + 4, at + 15)) !==
        'score.gpif\0'
    )
      continue
    const size = u32(at + 140)
    check(size <= max && size <= data.length)
    const bytes = new Uint8Array(size)
    for (let p = 0; p < size; p += 4096) {
      const start = 4096 * u32(at + 148 + p / 1024)
      const n = Math.min(size - p, 4096)
      check(start > 0 && start + n <= data.length)
      bytes.set(data.subarray(start, start + n), p)
    }
    return guitarArchive(bytes)
  }
  throw Error('Missing score.gpif in GPX file.')
}
