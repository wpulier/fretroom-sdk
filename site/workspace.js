export const labPrograms = [
  ['chord', 'Chord'],
  ['barre', 'Barre'],
  ['scale', 'Scale'],
  ['bend', 'Bend & slide'],
  ['parts', 'Parts'],
  ['free', 'Free play'],
  ['studio', 'Studio'],
  ['lesson', 'Lesson'],
]
const nav = document.querySelector('fretroom-nav')
if (nav) {
  const links = [
    ['lab', 'Guitar Lab', './'],
    ['editor', 'Playground', 'editor.html'],
    ['motion', 'Motion studio', 'motion.html'],
    ['guide', 'SDK guide', 'guide.html'],
  ]
  const root = nav.attachShadow({ mode: 'open' })
  root.innerHTML = `<style>
    :host{display:block;background:#fff;border-bottom:1px solid #dce1db;color:#1a312c}
    header,nav,a{display:flex;align-items:center}header{width:min(1224px,92%);margin:auto;justify-content:space-between;gap:20px;min-height:70px}
    a{color:inherit;gap:10px;font:600 14px DM,system-ui,sans-serif;text-decoration:none;white-space:nowrap}
    a:hover{color:#00675c;text-decoration:underline;text-underline-offset:4px}
    .brand{font:600 25px Fraunces,Georgia,serif;letter-spacing:-1px}
    nav{gap:clamp(12px,2.5vw,34px)}nav a{color:#536760;padding:10px 0}
    [aria-current]{color:#00675c;box-shadow:inset 0 -2px #00675c}
    .github{border:1px solid #dce1db;border-radius:9px;padding:8px 14px}
    @media(max-width:740px){header{display:grid;grid-template-columns:auto auto;gap:2px;padding-top:12px}nav{grid-area:2 / 1 / 3 / 3;justify-content:space-between;gap:5px}nav a{font-size:clamp(11px,3.4vw,14px);padding:13px 0}.github{justify-self:end;padding:6px 11px}}
  </style>
  <header><a class="brand" href="./"><img width="33" height="33" src="sdk/mark.svg" alt="">Fretroom</a>
  <nav aria-label="SDK">${links.map(([id, title, url]) => `<a href="${url}" ${id === nav.getAttribute('page') ? 'aria-current="page"' : ''}>${title}</a>`).join('')}</nav>
  <a class="github" href="https://github.com/wpulier/fretroom-sdk">GitHub ↗</a></header>`
}
