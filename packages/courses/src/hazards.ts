import { mulQuat, type Quat } from './geometry.js';
import type { Hazard, Vec3 } from './schema.js';

/** Sim ticks per second (the shared sim steps at 60 Hz; hazards are functions of the tick). */
export const HAZARD_TICK_HZ = 60;

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

/** Position and orientation of a kinematic hazard at a (possibly fractional) tick. */
export interface HazardPose {
  pos: Vec3;
  quat: Quat;
}

const phaseOf = (h: Hazard, tick: number, period: number): number =>
  tick / (period * HAZARD_TICK_HZ) + h.phase;

const yawQuat = (deg: number): Quat => [0, Math.sin((deg * DEG) / 2), 0, Math.cos((deg * DEG) / 2)];

/**
 * Pose of a kinematic hazard (tilter, slider, roller) at `tick`. Pure: the same tick always gives
 * the same pose on the server and on every client, which is what lets balls be pushed by it with
 * nothing but the tick on the wire. Zone hazards (popper, gust) have no pose: returns null.
 */
export function hazardPose(h: Hazard, tick: number): HazardPose | null {
  switch (h.kind) {
    case 'tilter': {
      const a = h.amplitudeDeg * DEG * Math.sin(TAU * phaseOf(h, tick, h.periodSeconds));
      const half = a / 2;
      const tilt: Quat =
        h.axis === 'x'
          ? [Math.sin(half), 0, 0, Math.cos(half)]
          : [0, 0, Math.sin(half), Math.cos(half)];
      return { pos: [...h.position], quat: mulQuat(yawQuat(h.rotation), tilt) };
    }
    case 'slider': {
      const s = 0.5 * Math.sin(TAU * phaseOf(h, tick, h.periodSeconds));
      return {
        pos: [
          h.position[0] + h.travel[0] * s,
          h.position[1] + h.travel[1] * s,
          h.position[2] + h.travel[2] * s,
        ],
        quat: yawQuat(h.rotation),
      };
    }
    case 'roller': {
      const t = phaseOf(h, tick, h.periodSeconds);
      if (h.path.type === 'circle') {
        const { center, radius } = h.path;
        const a = TAU * t * (h.reverse ? -1 : 1);
        return {
          pos: [center[0] + Math.cos(a) * radius, center[1], center[2] + Math.sin(a) * radius],
          quat: [0, 0, 0, 1],
        };
      }
      const k = 0.5 + 0.5 * Math.sin(TAU * t);
      const { a, b } = h.path;
      return {
        pos: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k],
        quat: [0, 0, 0, 1],
      };
    }
    default:
      return null;
  }
}

/** Heading of a roller at `tick` (radians, for drawing its spin): distance rolled / radius. */
export function rollerSpin(h: Hazard, tick: number): number {
  if (h.kind !== 'roller') return 0;
  const t = phaseOf(h, tick, h.periodSeconds);
  const len =
    h.path.type === 'circle'
      ? TAU * h.path.radius
      : Math.hypot(h.path.b[0] - h.path.a[0], h.path.b[2] - h.path.a[2]) * 2;
  return ((t * len) / h.radius) % TAU;
}

/** Is world point (x, z) inside the rotated rectangle footprint of a zone hazard? */
export function inZone(h: Hazard, x: number, z: number): boolean {
  if (h.kind !== 'popper' && h.kind !== 'gust') return false;
  const yaw = h.rotation * DEG;
  const dx = x - h.position[0];
  const dz = z - h.position[2];
  const lx = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const lz = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  return Math.abs(lx) <= h.footprint[0] / 2 && Math.abs(lz) <= h.footprint[1] / 2;
}

/** Tick count of one full cycle of a timed hazard. */
export function cycleTicks(h: Hazard): number {
  return 'periodSeconds' in h ? Math.max(1, Math.round(h.periodSeconds * HAZARD_TICK_HZ)) : 1;
}

/** Position inside the current cycle (0 .. cycleTicks-1), with the hazard's phase offset. */
export function cycleTick(h: Hazard, tick: number): number {
  const n = cycleTicks(h);
  const off = Math.round(h.phase * n);
  return (((Math.floor(tick) + off) % n) + n) % n;
}

/**
 * Popper: the cycle tick at which balls are popped is 0 (one tick). Gust: active while the cycle
 * tick is below `activeSeconds`. Returns whether the hazard acts on balls this very tick.
 */
export function zoneActive(h: Hazard, tick: number): boolean {
  if (h.kind === 'popper') return cycleTick(h, tick) === 0;
  if (h.kind === 'gust') return cycleTick(h, tick) < h.activeSeconds * HAZARD_TICK_HZ;
  return false;
}

/** Seconds until a timed zone hazard next acts (0 while a gust is blowing); Infinity for others. */
export function secondsUntilActive(h: Hazard, tick: number): number {
  if (h.kind !== 'popper' && h.kind !== 'gust') return Infinity;
  const c = cycleTick(h, tick);
  if (h.kind === 'gust' && c < h.activeSeconds * HAZARD_TICK_HZ) return 0;
  return (cycleTicks(h) - c) / HAZARD_TICK_HZ;
}

/** Should the HUD warn about this hazard right now (it is about to act, or is acting)? */
export function hazardWarning(h: Hazard, tick: number): boolean {
  if (h.kind !== 'popper' && h.kind !== 'gust') return false;
  return secondsUntilActive(h, tick) <= h.warnSeconds;
}
