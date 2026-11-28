/**
 * The "How to play" hole: a fixed list of steps, each with an on-screen prompt and a completion
 * test on a few facts the game reports every tick. Pure logic (no DOM, no Three.js) so it can be
 * unit tested; `Game` feeds it facts and shows `prompt`.
 */
export const TUTORIAL_STEPS = [
  {
    id: 'walk',
    title: 'Walk to your ball',
    prompt:
      'Run to your ball with W A S D. (Drag the right mouse button or press Z / C to turn the camera.)',
  },
  {
    id: 'hit',
    title: 'Charge and hit',
    prompt:
      'Hold the left mouse button to charge the power bar, then release to hit. A gentle tap is fine.',
  },
  {
    id: 'sprint',
    title: 'Sprint and watch the key',
    prompt:
      'Hold Shift while you run to sprint. Sprinting unwinds the brass key (top left). Sprint until it drops under 70%.',
  },
  {
    id: 'post',
    title: 'Rewind at a Winding Post',
    prompt: 'Run to the brass Winding Post and stand next to it until your key is wound up again.',
  },
  {
    id: 'bonk',
    title: 'Bonk a dummy',
    prompt: 'Walk up to the orange dummy and press F (or right-click) to bonk it over.',
  },
  { id: 'crate', title: 'Grab a crate', prompt: 'Run into the ? crate to pick up a gadget.' },
  {
    id: 'gadget',
    title: 'Use your gadget',
    prompt: 'Press Q to use your gadget. The Desk Fan blows balls (and Windups) away.',
  },
  {
    id: 'sink',
    title: 'Sink the ball',
    prompt:
      'Now sink your ball in the cup at the far end: walk to it, hold left mouse, release to hit. Any number of strokes.',
  },
] as const;

export type TutorialStepId = (typeof TUTORIAL_STEPS)[number]['id'];

/** What the game tells the tutorial each tick. */
export interface TutorialFacts {
  /** Horizontal distance from the Windup to the ball (m). */
  ballDistance: number;
  /** The ball is at rest. */
  ballResting: boolean;
  /** Strokes taken so far. */
  strokes: number;
  /** Key level 0..1 and whether the Windup is sprinting right now. */
  key: number;
  sprinting: boolean;
  /** Distance to the nearest Winding Post (m). */
  postDistance: number;
  /** A practice dummy is toppled. */
  dummyDown: boolean;
  /** The Windup holds a gadget / has used one. */
  hasGadget: boolean;
  usedGadget: boolean;
  /** The ball is in the cup. */
  holed: boolean;
}

export const POST_REWIND_RADIUS = 1.6;
export const BALL_REACH = 1.0;

export class TutorialProgress {
  index = 0;
  /** Set once the last step is done. */
  finished = false;
  private sprinted = false;
  private keyLow = false;
  private seenGadget = false;

  get step(): (typeof TUTORIAL_STEPS)[number] | null {
    return this.finished ? null : TUTORIAL_STEPS[this.index]!;
  }

  /** Feeds one tick of facts; advances past every step that is now satisfied. Returns true if the step changed. */
  update(f: TutorialFacts): boolean {
    if (this.finished) return false;
    if (f.sprinting) this.sprinted = true;
    if (this.sprinted && f.key < 0.7) this.keyLow = true;
    if (f.hasGadget) this.seenGadget = true;
    const before = this.index;
    for (;;) {
      const s = TUTORIAL_STEPS[this.index]!;
      let done = false;
      switch (s.id) {
        case 'walk':
          done = f.ballDistance <= BALL_REACH;
          break;
        case 'hit':
          done = f.strokes >= 1;
          break;
        case 'sprint':
          done = this.keyLow;
          break;
        case 'post':
          done = this.keyLow && f.postDistance <= POST_REWIND_RADIUS && f.key >= 0.95;
          break;
        case 'bonk':
          done = f.dummyDown;
          break;
        case 'crate':
          done = this.seenGadget;
          break;
        case 'gadget':
          done = f.usedGadget;
          break;
        case 'sink':
          done = f.holed;
          break;
      }
      if (!done) break;
      if (this.index === TUTORIAL_STEPS.length - 1) {
        this.finished = true;
        this.index = TUTORIAL_STEPS.length;
        break;
      }
      this.index++;
    }
    return this.index !== before;
  }
}
