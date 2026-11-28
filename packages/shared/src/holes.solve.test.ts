import {
  COURSES,
  KITCHEN_TABLE,
  PRACTICE_HOLES,
  SOLUTIONS,
  TUTORIAL_HOLE,
  type Hole,
} from '@golfwars/courses';
import { beforeAll, describe, expect, it } from 'vitest';
import { NO_INPUT, Windup } from './character/windup.js';
import { STEP_DT } from './physics/config.js';
import { createCourseWorld, initPhysics } from './physics/golfSim.js';
import { replaySolution } from './solve.js';

beforeAll(async () => {
  await initPhysics();
});

const ALL: Hole[] = [...KITCHEN_TABLE, ...PRACTICE_HOLES, TUTORIAL_HOLE];

describe('hole solvability (solutions come from tools/solve-holes.mjs)', () => {
  for (const hole of ALL) {
    it(`${hole.id} "${hole.name}" can be holed within par + 2 (par ${hole.par})`, () => {
      const solution = SOLUTIONS[hole.id];
      expect(
        solution,
        `no stored solution for ${hole.id}: run node tools/solve-holes.mjs`,
      ).toBeDefined();
      const r = replaySolution(hole, solution!);
      expect(r.holed).toBe(true);
      expect(r.outOfBounds).toBe(0);
      expect(r.strokes).toBeLessThanOrEqual(hole.par + 2);
    });
  }
});

/** Walks a Windup along the hole's authored route with plain forward input. */
function walkRoute(hole: Hole): { reached: boolean; fell: boolean; seconds: number; end: number } {
  const lane = createCourseWorld(hole, 'static');
  const [tx, ty, tz] = hole.tee;
  const w = new Windup(0, lane.world, lane.loaded, [tx, ty, tz + 0.001]);
  const route = hole.route!;
  let fell = false;
  let steps = 0;
  let wp = 0;
  const maxSteps = 60 * 90;
  while (wp < route.length && steps < maxSteps && !fell) {
    const [x, , z] = w.position();
    const [gx, gz] = route[wp]!;
    if (Math.hypot(gx - x, gz - z) < 0.35) {
      wp++;
      continue;
    }
    const ev = w.step({
      ...NO_INPUT,
      moveZ: 1,
      cameraYaw: Math.atan2(-(gx - x), -(gz - z)),
    });
    if (ev.fell) fell = true;
    steps++;
  }
  const [x, , z] = w.position();
  const [cx, , cz] = hole.cup.position;
  w.dispose();
  lane.world.free();
  return {
    reached: wp >= route.length,
    fell,
    seconds: steps * STEP_DT,
    end: Math.hypot(cx - x, cz - z),
  };
}

describe('a Windup can walk from the tee to the cup', () => {
  for (const hole of ALL.filter((h) => h.route)) {
    it(`${hole.id} "${hole.name}"`, () => {
      const r = walkRoute(hole);
      expect(r.fell).toBe(false);
      expect(r.reached).toBe(true);
      expect(r.end).toBeLessThan(2.2);
      // Not an endurance test: a player should get there in well under a minute.
      expect(r.seconds).toBeLessThan(60);
    });
  }

  it('every course hole has a route', () => {
    for (const c of COURSES)
      for (const h of c.holes.filter((x) => x.theme)) expect(h.route).toBeDefined();
  });
});
