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
  private blocked = 0
  private blockedTime = 0
  private stalled = 0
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
    this.blocked = this.blockedTime = this.stalled = 0
  }
  /** A picture begins. Our own work on the one before it took `work` ms. */
  picture(now: number, work: number, copy = 0, fading = false) {
    const gap = now - this.prior
    this.prior = now
    // A blend still pays for both shadow modes. Keep the trial open and
    // measure the new mode only once the blend is complete.
    if (fading) return this.forget()
    // The canvas copy can wait for the GPU. Its time is included in work,
    // so a frame spent mostly in that call can look CPU-bound. Exclude idle
    // time and require sustained waits before shortening the sampling round.
    const waiting =
      copy > refresh / 2 &&
      copy >= work / 2 &&
      gap >= copy &&
      gap < work + Math.min(250, Math.max(1.25 * refresh, copy))
    if (gap > 250 && !waiting) return this.forget()
    this.count++
    this.time += gap
    // The processor alone would have missed the refresh, or come one later.
    const ours = work > 0.9 * refresh && gap < work + 1.25 * refresh
    const late = gap > 1.3 * refresh
    if (late && (!ours || waiting)) this.late++
    if (late && waiting) {
      this.blocked++
      this.blockedTime += gap
    } else this.blocked = this.blockedTime = 0
    // Six consecutive copies can take more than ten seconds on a fallback
    // renderer. After two whole seconds spent inside consecutive copies,
    // try the next existing level. A single cold draw isn't enough.
    this.stalled = waiting && copy >= 1000 ? this.stalled + 1 : 0
    const stalled = this.stalled >= 2
    if (
      !stalled &&
      this.count < some &&
      (this.blocked < 6 || this.blockedTime < some * refresh)
    )
      return
    // Compare the recent run of blocked frames, without dilution by faster
    // frames before the slowdown. Shorter copies only help if the actual
    // intervals between frames improve.
    const took =
        stalled || this.blocked > few
          ? this.blockedTime / this.blocked
          : this.time / this.count,
      slow = stalled || this.late > few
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
