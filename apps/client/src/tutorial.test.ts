import { describe, expect, it } from 'vitest';
import { TUTORIAL_STEPS, TutorialProgress, type TutorialFacts } from './tutorial.js';

const base: TutorialFacts = {
  ballDistance: 5,
  ballResting: true,
  strokes: 0,
  key: 1,
  sprinting: false,
  postDistance: 9,
  dummyDown: false,
  hasGadget: false,
  usedGadget: false,
  holed: false,
};

describe('tutorial progress', () => {
  it('teaches in order: walk, hit, sprint, post, bonk, crate, gadget, sink', () => {
    expect(TUTORIAL_STEPS.map((s) => s.id)).toEqual([
      'walk',
      'hit',
      'sprint',
      'post',
      'bonk',
      'crate',
      'gadget',
      'sink',
    ]);
  });

  it('advances one step at a time as facts come in and finishes at the hole-out', () => {
    const t = new TutorialProgress();
    const f = { ...base };
    expect(t.step?.id).toBe('walk');
    f.ballDistance = 0.5;
    t.update(f);
    expect(t.step?.id).toBe('hit');
    f.strokes = 1;
    t.update(f);
    expect(t.step?.id).toBe('sprint');
    f.sprinting = true;
    f.key = 0.6;
    t.update(f);
    expect(t.step?.id).toBe('post');
    f.sprinting = false;
    f.postDistance = 1;
    f.key = 0.97;
    t.update(f);
    expect(t.step?.id).toBe('bonk');
    f.dummyDown = true;
    t.update(f);
    expect(t.step?.id).toBe('crate');
    f.hasGadget = true;
    t.update(f);
    expect(t.step?.id).toBe('gadget');
    f.hasGadget = false;
    f.usedGadget = true;
    t.update(f);
    expect(t.step?.id).toBe('sink');
    expect(t.finished).toBe(false);
    f.holed = true;
    t.update(f);
    expect(t.finished).toBe(true);
    expect(t.step).toBeNull();
  });

  it('does not skip ahead: standing at the post with a full key does nothing before the key was low', () => {
    const t = new TutorialProgress();
    t.update({ ...base, ballDistance: 0.4, strokes: 1, postDistance: 0.5, key: 1 });
    expect(t.step?.id).toBe('sprint');
  });
});
