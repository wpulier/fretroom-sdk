export const labPrograms = [
  [
    'chord',
    'Chord shapes',
    'Compare seventh chords across three root strings.',
    'shape',
  ],
  [
    'barre',
    'Barre',
    'Draw a barre across six strings with a single guide.',
    'shape',
  ],
  [
    'scale',
    'Minor pentatonic',
    'Label each degree of the scale on the fretboard.',
    'shape',
  ],
  [
    'bend',
    'Bend and slide',
    'Combine a pitch bend, slide and arrow in one sequence.',
    'movement',
  ],
  [
    'parts',
    'Guitar parts',
    'Highlight a fret, hide a string and change its color.',
    'api',
  ],
  [
    'free',
    'Free play',
    'Build a chord by tapping frets and strum in either direction.',
    'api',
  ],
  [
    'studio',
    'Camera and bridge',
    'Move from a full guitar to a close-up of the bridge.',
    'api',
  ],
  [
    'lesson',
    'Pick and slide',
    'Sequence captions, finger positions and a slide in a lesson.',
    'lessons',
  ],
  [
    'midi',
    'MIDI input',
    'Send note messages to the second string without a MIDI device.',
    'midi',
  ],
]
export const motionPrograms = [
  [
    'Pattern',
    'Picking patterns',
    'Play an editable pattern with fingers, a pick or both.',
  ],
  [
    'Bend',
    'Whole-step bend',
    'Raise the pitch two semitones and inspect string displacement.',
  ],
  [
    'Fret',
    'Press and release',
    'Watch the fingertip press the string against the fret.',
  ],
  ['Slide', 'Two-fret slide', 'Move a held note from fret five to seven.'],
  [
    'Pick',
    'Alternate picking',
    'Compare downstrokes and upstrokes at half speed.',
  ],
  [
    'Legato',
    'Hammer-on and pull-off',
    'Sound three notes with a single pick stroke.',
  ],
  [
    'Fingerstyle',
    'Fingerstyle',
    'Pick four strings with the thumb and three fingers.',
  ],
]
export const playgroundURL = (key, motion = false) => {
  const url = new URL('editor.html', location.href)
  url.searchParams.set('program', motion ? 'motion' : key)
  if (motion) url.searchParams.set('clip', key)
  return url
}
const nav = document.querySelector('fretroom-nav')
if (nav) {
  const links = [
    ['editor', 'Playground', 'editor.html'],
    ['examples', 'Examples', 'examples.html'],
    ['guide', 'Docs', 'guide.html'],
  ]
  nav.innerHTML = `<header class="wrap">
    <a class="home" href="../">Fretroom</a>
    <nav aria-label="SDK">${links.map(([id, title, url]) => `<a href="${url}" ${id === nav.getAttribute('page') ? 'aria-current="page"' : ''}>${title}</a>`).join('')}</nav>
    <a class="version" href="guide.html#changelog" aria-label="Changelog for v3.5.0">Motion preview</a>
    <a class="github" href="https://github.com/wpulier/fretroom-sdk">GitHub <span aria-hidden="true">↗</span></a>
  </header>`
}
