const { scheduler } = globalThis as {
  scheduler?: { yield?(): Promise<void> }
}
/**
 * Lets the page answer and draw, and goes on at once if it has nothing to do.
 * Waiting for the next frame here costs up to 70 ms each time while the card is
 * busy with the very programs it was asked for.
 */
export const turn = () =>
  scheduler?.yield?.() ?? new Promise<void>((done) => setTimeout(done))
/** Does all the steps of a job at once. */
export function finish<T>(job: Generator<void, T>): T {
  for (;;) {
    const step = job.next()
    if (step.done) return step.value
  }
}
/** Does them a few at a time, so that the page stays free to respond. */
export async function inTurns<T>(job: Generator<void, T>, guard: () => void) {
  let since = performance.now()
  for (;;) {
    const step = job.next()
    if (step.done) return step.value
    if (performance.now() - since < 30) continue
    await turn()
    guard()
    since = performance.now()
  }
}
