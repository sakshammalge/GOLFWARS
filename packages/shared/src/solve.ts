import type { Hole, SolutionStroke } from '@golfwars/courses';
import { PHYSICS } from './physics/config.js';
import { GolfSim } from './physics/golfSim.js';

export interface ReplayResult {
  holed: boolean;
  /** Strokes taken (including out-of-bounds penalties). */
  strokes: number;
  /** Sim ticks used. */
  ticks: number;
  /** Final ball position. */
  finalPos: [number, number, number];
  /** Number of out-of-bounds resets on the way (a solution should have none). */
  outOfBounds: number;
}

/**
 * Plays a list of strokes on a fresh sim of the hole (hazards live, driven by the sim tick): wait
 * `wait` ticks with the ball at rest, shoot, then step until the ball rests or drops in the cup.
 * Deterministic: the same strokes give the same result every time, which is what the holeability
 * check in CI relies on.
 */
export function replaySolution(
  hole: Hole,
  strokes: readonly SolutionStroke[],
  maxStepsPerStroke = 60 * 20,
): ReplayResult {
  const sim = new GolfSim(hole);
  let taken = 0;
  let oob = 0;
  let holed = false;
  for (const s of strokes) {
    for (let i = 0; i < s.wait; i++) sim.step();
    if (!sim.shoot(s.yaw, s.power)) break;
    taken++;
    for (let i = 0; i < maxStepsPerStroke; i++) {
      const ev = sim.step();
      if (ev.outOfBounds) {
        oob++;
        taken += PHYSICS.outOfBoundsPenalty;
        break;
      }
      if (ev.holed) holed = true;
      if (ev.holed || ev.rest) break;
    }
    if (holed) break;
  }
  const result: ReplayResult = {
    holed,
    strokes: taken,
    ticks: sim.tick,
    finalPos: sim.position(),
    outOfBounds: oob,
  };
  sim.dispose();
  return result;
}
