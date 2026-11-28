import { inZone, zoneActive, type Hazard } from '@golfwars/courses';
import type { Ball } from './physics/golfSim.js';
import { PHYSICS, STEP_DT } from './physics/config.js';

/**
 * Effects of the timed zone hazards on balls for one sim tick: the toaster pops a ball upward once
 * per cycle, a steam vent pushes balls while it blows. Pure function of `tick` and the balls'
 * positions (the kinematic hazards are moved by `LoadedHole.moveHazards`). Ball-only: Windups
 * are not affected, so client prediction stays exact.
 */
export function applyZoneHazards(
  hazards: readonly Hazard[],
  tick: number,
  balls: Iterable<Ball>,
): void {
  if (hazards.length === 0) return;
  for (const hz of hazards) {
    if (hz.kind !== 'popper' && hz.kind !== 'gust') continue;
    if (!zoneActive(hz, tick)) continue;
    for (const ball of balls) {
      if (ball.state === 'holed' || ball.state === 'trapped') continue;
      const [x, y, z] = ball.position();
      if (!inZone(hz, x, z) || Math.abs(y - hz.position[1] - PHYSICS.ball.radius) > 0.6) continue;
      if (hz.kind === 'popper') {
        const vy = ball.velocity()[1];
        ball.addVelocity([0, Math.max(0, hz.popSpeed - vy), 0]);
      } else {
        const len = Math.hypot(hz.dir[0], hz.dir[1]) || 1;
        const a = hz.accel * STEP_DT;
        ball.addVelocity([(hz.dir[0] / len) * a, 0, (hz.dir[1] / len) * a]);
      }
    }
  }
}
