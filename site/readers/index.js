import { archive, gpx } from './archive.js'
import { musicXML } from './xml.js'
import { midi } from './midi.js'
import { guitarPro } from './guitar-pro.js'
import { requireScore as check } from './score.js'

export async function readScore(bytes, choice, library) {
  check(
    bytes.length > 0 && bytes.length <= 8000000,
    'Choose a score up to 8 MB.',
  )
  const signature = String.fromCharCode(...bytes.subarray(0, 4))
  if (signature === 'MThd') return midi(bytes, choice)
  let gp
  if (signature === 'PK\x03\x04') {
    const file = await archive(bytes)
    if (file.musicXML) return musicXML(file.musicXML, choice)
    gp = file.gp
  } else if (['BCFZ', 'BCFS'].includes(signature)) gp = gpx(bytes).gp
  else {
    const first = new TextDecoder().decode(bytes.subarray(0, 256))
    if (first.trimStart().startsWith('<')) return musicXML(bytes, choice)
    check(
      /^FICHIER GUITAR PRO v[3-5]\./.test(first.slice(1)) && bytes.length >= 32,
      'Unsupported score. Choose Guitar Pro, MusicXML or standard MIDI.',
    )
    gp = bytes
  }
  return guitarPro(gp, choice, await library())
}
