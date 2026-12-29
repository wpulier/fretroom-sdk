// What the checks of the Playground do on its page.
import { catalog } from '../dist/pieces.js'

/** Waits until the piece that was asked for is on the stage. */
export const settled = (page) =>
  page.waitForFunction(
    () =>
      window.player &&
      !document.querySelector('#play').disabled &&
      document.querySelector('#waiting').hidden &&
      !player.moving(),
  )

/** Unfolds the shelf of an example, as somebody would who looks for it. */
export async function unfold(page, id) {
  const shelf = catalog.find((c) => c.items.some((x) => x.id === id))
  if (!shelf) throw Error('There is no example ' + id)
  await page.evaluate(() => {
    const examples = document.querySelector('#examples')
    if (examples.ariaPressed !== 'true') examples.click()
    if (document.querySelector('#fold').ariaExpanded !== 'true')
      document.querySelector('#fold').click()
  })
  const head = page.locator(`[data-category="${shelf.id}"] .category`)
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click()
}

/** Puts an example on the stage. `way` is the way it is played. */
export async function choose(page, id, { way } = {}) {
  await unfold(page, id)
  await page.click(`#list [data-row="${id}"]`)
  await settled(page)
  if (!way) return
  await page.click(`#ways [data-way=${way}]`)
  await settled(page)
}

/** Opens a piece that only a link has. */
export async function demo(page, link) {
  const { origin } = new URL(page.url())
  await page.goto(`${origin}/playground.html?${link}`)
  await settled(page)
}
