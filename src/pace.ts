// How many of the pixels to draw, and whether to draw shadows, on a computer whose
// graphics cannot keep up. The pose and its timing are never touched.
//
// A picture can be late for three reasons. When our own work on the processor
// takes too long, fewer pixels change nothing. When the graphics take too long,
// they help. When it is neither, the page around us may be slow, so fewer pixels
// are tried, and given up if the pictures come no faster.

const steps = [1, 0.78, 0.6]
/** Pictures that are judged together. */
const some = 90
const few = 4
const refresh = 1000 / 60

export class Pace {
  /** 0 is the full picture, 1 has fewer pixels, 2 fewer still and no shadows. */
  level = 0
  private prior = 0
  private count = 0
  private time = 0
  private late = 0
  // How many good rounds until more pixels are tried, and how many have passed.
  private patience = 5
  private good = 0
  private raised = false
  // Fewer pixels being tried: from which level, and how long a picture took there.
  private trial?: { from: number; took: number }
  // Rounds to leave it alone after a trial that did nothing.
  private pause = 0
  get scale() {
    return steps[this.level]
  }
  /** Pictures that are not drawn, or wait for a program, say nothing about speed. */
  forget() {
    this.count = this.time = this.late = 0
  }
  /** A picture begins. Our own work on the one before it took `work` ms. */
  picture(now: number, work: number) {
    const gap = now - this.prior
    this.prior = now
    if (gap > 250) return this.forget()
    this.count++
    this.time += gap
    // The processor alone would have missed the refresh, or come one later.
    const ours = work > 0.9 * refresh && gap < work + 1.25 * refresh
    if (gap > 1.3 * refresh && !ours) this.late++
    if (this.count < some) return
    const took = this.time / this.count,
      slow = this.late > few
    this.forget()
    if (slow) this.lower(took)
    else this.keep()
  }
  private lower(took: number) {
    this.good = 0
    if (this.pause && this.pause--) return
    // More pixels were too many, so wait longer before the next try.
    if (this.raised) this.patience = Math.min(40, 2 * this.patience)
    this.raised = false
    if (this.trial && took < 0.9 * this.trial.took) this.trial = undefined
    this.trial ??= { from: this.level, took }
    if (this.level < steps.length - 1) this.level++
    else {
      if (this.trial.from < this.level) this.pause = 40
      this.level = this.trial.from
      this.trial = undefined
    }
  }
  private keep() {
    this.trial = undefined
    if (this.raised) this.patience = 5
    this.raised = false
    if (!this.level || ++this.good < this.patience) return
    this.good = 0
    this.level--
    this.raised = true
  }
}
