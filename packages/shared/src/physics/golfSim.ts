import RAPIER from '@dimforge/rapier3d-compat';
import type { Collider, RigidBody, World } from '@dimforge/rapier3d-compat';
import {
  loadHoleIntoWorld,
  type Hole,
  type HazardMode,
  type LoadedHole,
  type Surface,
} from '@golfwars/courses';
import { applyZoneHazards } from '../hazards.js';
import { BALL_GROUPS } from '../character/groups.js';
import { PHYSICS, STEP_DT } from './config.js';

export type Vec3 = [number, number, number];
/**
 * moving: in play. resting: waiting for the next shot. holed: in the cup. trapped: frozen in a
 * Bubble Wand bubble (cannot be hit, comes back at rest).
 */
export type BallPhase = 'moving' | 'resting' | 'holed' | 'trapped';

export interface StepEvents {
  /** Ball just came to rest (after having been in motion). */
  rest: boolean;
  /** Ball dropped into the cup. */
  holed: boolean;
  /** Ball left the course and was reset to its last resting position (a penalty stroke). */
  outOfBounds: boolean;
}

const NO_EVENTS: StepEvents = { rest: false, holed: false, outOfBounds: false };

let initPromise: Promise<void> | null = null;
/** Initialises the Rapier WASM once. Await before constructing any `GolfSim`. */
export function initPhysics(): Promise<void> {
  initPromise ??= RAPIER.init();
  return initPromise;
}

export interface CourseWorld {
  world: World;
  loaded: LoadedHole;
}

/**
 * Builds the Rapier world for one hole: course colliders only, ready for queries. `mode` says how
 * hazards appear (see `HazardMode`); a `dynamic` world must be moved with `loaded.moveHazards(tick)`
 * before every step, and `startTick` is the tick its hazards start at.
 */
export function createCourseWorld(
  hole: Hole,
  mode: HazardMode = 'dynamic',
  startTick = 0,
): CourseWorld {
  const world = new RAPIER.World({ x: 0, y: PHYSICS.gravity, z: 0 });
  world.timestep = STEP_DT;
  const loaded = loadHoleIntoWorld(
    world,
    hole,
    {
      surfaces: PHYSICS.surfaces,
      wallRestitution: PHYSICS.wallRestitution,
      bumperRestitution: PHYSICS.bumperRestitution,
    },
    mode,
    startTick,
  );
  // Course colliders are static: one step puts them in the broad phase so character-controller
  // and ray queries work before the first real tick.
  world.step();
  return { world, loaded };
}

/**
 * One golf ball in a Rapier world. Several balls can share a world (M3 matches): they only see the
 * course (`BALL_GROUPS`), never each other or any Windup. Per tick call `prepare()` on every ball,
 * step the world once, then `afterStep()` on every ball.
 */
export class Ball {
  private readonly body: RigidBody;
  private readonly collider: Collider;
  private phase: BallPhase = 'moving';
  private restTime = 0;
  private lastRest: Vec3;
  private grounded: Surface | null = null;
  /** Seconds left in a bubble trap, and whether the ball was resting when it got trapped. */
  private trapLeft = 0;
  private trapWasResting = false;

  constructor(
    private readonly world: World,
    private readonly loaded: LoadedHole,
  ) {
    const b = PHYSICS.ball;
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setCcdEnabled(true)
        .setLinearDamping(b.airLinearDamping)
        .setAngularDamping(b.airAngularDamping),
    );
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.ball(b.radius)
        .setMass(b.mass)
        .setRestitution(b.restitution)
        .setFriction(b.friction)
        // Windups and other balls are invisible to the ball (see character/groups.ts).
        .setCollisionGroups(BALL_GROUPS),
      this.body,
    );
    this.lastRest = this.teePosition();
    this.teleport(this.lastRest);
    this.phase = 'resting';
  }

  /** Ball-centre position when sitting on the tee. */
  teePosition(): Vec3 {
    const [x, y, z] = this.loaded.tee;
    return [x, y + PHYSICS.ball.radius + 0.002, z];
  }

  get state(): BallPhase {
    return this.phase;
  }

  /** The surface the ball is currently touching, if any. */
  get surface(): Surface | null {
    return this.grounded;
  }

  get lastRestingPosition(): Vec3 {
    return [...this.lastRest];
  }

  position(): Vec3 {
    const p = this.body.translation();
    return [p.x, p.y, p.z];
  }

  /** Ball orientation as a quaternion [x, y, z, w] (for rendering the roll). */
  rotation(): [number, number, number, number] {
    const q = this.body.rotation();
    return [q.x, q.y, q.z, q.w];
  }

  velocity(): Vec3 {
    const v = this.body.linvel();
    return [v.x, v.y, v.z];
  }

  speed(): number {
    const v = this.body.linvel();
    return Math.hypot(v.x, v.y, v.z);
  }

  /** Puts the ball at rest at `pos` (used for resets and by the aim-preview scratch sim). */
  teleport(pos: Vec3, markAsLastRest = true): void {
    if (this.trapLeft > 0) {
      // Moving a trapped ball (reset, cheat) ends the trap.
      this.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      this.trapLeft = 0;
    }
    this.body.setTranslation({ x: pos[0], y: pos[1], z: pos[2] }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.phase = 'resting';
    this.restTime = 0;
    this.grounded = null;
    if (markAsLastRest) this.lastRest = [...pos];
  }

  /**
   * Freezes the ball in place for `seconds` (Bubble Wand): no movement, no shots, no cup. When the
   * time is up it is released: a ball that was resting is at rest again, one that was rolling or
   * in the air is released with zero speed and settles (and rests) by itself.
   */
  trap(seconds: number): boolean {
    if (this.phase === 'holed') return false;
    if (this.phase === 'trapped') {
      this.trapLeft = Math.max(this.trapLeft, seconds);
      return true;
    }
    this.trapWasResting = this.phase === 'resting';
    this.trapLeft = seconds;
    this.phase = 'trapped';
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
    return true;
  }

  /** Seconds of trap left (0 when not trapped). */
  get trappedFor(): number {
    return this.phase === 'trapped' ? this.trapLeft : 0;
  }

  /** Adds to the velocity (fan, magnet). A resting ball starts moving; holed / trapped balls ignore it. */
  addVelocity(dv: Vec3): void {
    if (this.phase === 'holed' || this.phase === 'trapped') return;
    const v = this.body.linvel();
    this.body.setLinvel({ x: v.x + dv[0], y: v.y + dv[1], z: v.z + dv[2] }, true);
    if (this.phase === 'resting') {
      this.phase = 'moving';
      this.restTime = 0;
    }
  }

  /** A moving ball stops dead where it is and counts as resting (Gum Blob). Returns whether it did. */
  stopDead(): boolean {
    if (this.phase !== 'moving') return false;
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.phase = 'resting';
    this.restTime = 0;
    this.lastRest = this.position();
    return true;
  }

  /** Launch velocity for a shot: yaw in radians (0 = towards -z), power in 0..1. */
  static shotVelocity(yaw: number, power: number): Vec3 {
    const p = Math.min(1, Math.max(0, power));
    const speed = PHYSICS.shot.minSpeed + (PHYSICS.shot.maxSpeed - PHYSICS.shot.minSpeed) * p;
    const loft = (PHYSICS.shot.loftDeg * Math.PI) / 180;
    const flat = speed * Math.cos(loft);
    return [-Math.sin(yaw) * flat, speed * Math.sin(loft), -Math.cos(yaw) * flat];
  }

  /** Hits the ball. Only allowed while resting; returns whether the shot was taken. */
  shoot(yaw: number, power: number): boolean {
    if (this.phase !== 'resting') return false;
    this.lastRest = this.position();
    const [vx, vy, vz] = Ball.shotVelocity(yaw, power);
    this.body.setLinvel({ x: vx, y: vy, z: vz }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.phase = 'moving';
    this.restTime = 0;
    return true;
  }

  /** Before `world.step()`: finds the surface underfoot and sets the rolling damping. */
  prepare(): void {
    if (this.phase === 'trapped') return;
    this.updateGrounded();
    const mat = this.grounded ? PHYSICS.surfaces[this.grounded] : null;
    this.body.setLinearDamping(mat ? mat.rollLinearDamping : PHYSICS.ball.airLinearDamping);
    this.body.setAngularDamping(mat ? mat.rollAngularDamping : PHYSICS.ball.airAngularDamping);
  }

  /** After `world.step()`: out of bounds, cup and rest detection. */
  afterStep(): StepEvents {
    if (this.phase === 'holed') return NO_EVENTS;
    if (this.phase === 'trapped') {
      this.trapLeft -= STEP_DT;
      if (this.trapLeft <= 1e-9) this.release();
      return NO_EVENTS;
    }
    const events: StepEvents = { rest: false, holed: false, outOfBounds: false };

    const pos = this.position();
    if (this.isOutOfBounds(pos)) {
      this.teleport(this.lastRest, false);
      events.outOfBounds = true;
      return events;
    }

    if (
      this.world.intersectionPair(this.collider, this.loaded.cupSensor) &&
      this.speed() < PHYSICS.cup.maxSpeed
    ) {
      this.phase = 'holed';
      events.holed = true;
      return events;
    }

    if (this.phase === 'moving') {
      this.updateGrounded();
      if (this.grounded && this.speed() < PHYSICS.rest.speed) {
        this.restTime += STEP_DT;
        if (this.restTime >= PHYSICS.rest.seconds) {
          this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          this.phase = 'resting';
          this.lastRest = this.position();
          events.rest = true;
        }
      } else {
        this.restTime = 0;
      }
    }
    return events;
  }

  private release(): void {
    this.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.trapLeft = 0;
    this.restTime = 0;
    if (this.trapWasResting) {
      this.phase = 'resting';
      this.lastRest = this.position();
    } else {
      this.phase = 'moving';
    }
  }

  /** Removes the ball from the world. */
  dispose(): void {
    this.world.removeCollider(this.collider, false);
    this.world.removeRigidBody(this.body);
  }

  private updateGrounded(): void {
    const p = this.body.translation();
    const ray = new RAPIER.Ray({ x: p.x, y: p.y, z: p.z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(
      ray,
      PHYSICS.ball.radius + 0.04,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      BALL_GROUPS,
      this.collider,
    );
    this.grounded = hit ? (this.loaded.surfaceByCollider.get(hit.collider.handle) ?? null) : null;
  }

  private isOutOfBounds(p: Vec3): boolean {
    const b = this.loaded.bounds;
    const m = PHYSICS.boundsMargin;
    return (
      p[1] < b.minY - PHYSICS.fallBelowMargin ||
      p[0] < b.minX - m ||
      p[0] > b.maxX + m ||
      p[2] < b.minZ - m ||
      p[2] > b.maxZ + m
    );
  }
}

/**
 * One hole's physics for offline play: the course colliders plus a single golf ball, advanced in
 * fixed 60 Hz steps. No rendering and no browser APIs. Online matches use `MatchSim`, which puts
 * several `Ball`s (and Windups) in one world.
 */
export class GolfSim {
  readonly world: World;
  readonly loaded: LoadedHole;
  private readonly ball: Ball;
  /** Steps taken so far: the clock the hole's hazards run on. */
  tick = 0;

  /**
   * `initPhysics()` must have resolved. `hazards`: `dynamic` (default; hazards move with `tick`),
   * `static` or `none` (the aim preview uses `static`: it ignores moving hazards).
   */
  constructor(
    readonly hole: Hole,
    hazards: HazardMode = 'dynamic',
  ) {
    const cw = createCourseWorld(hole, hazards);
    this.world = cw.world;
    this.loaded = cw.loaded;
    this.ball = new Ball(this.world, this.loaded);
  }

  teePosition(): Vec3 {
    return this.ball.teePosition();
  }
  get state(): BallPhase {
    return this.ball.state;
  }
  get surface(): Surface | null {
    return this.ball.surface;
  }
  get lastRestingPosition(): Vec3 {
    return this.ball.lastRestingPosition;
  }
  position(): Vec3 {
    return this.ball.position();
  }
  rotation(): [number, number, number, number] {
    return this.ball.rotation();
  }
  velocity(): Vec3 {
    return this.ball.velocity();
  }
  speed(): number {
    return this.ball.speed();
  }
  teleport(pos: Vec3, markAsLastRest = true): void {
    this.ball.teleport(pos, markAsLastRest);
  }
  static shotVelocity(yaw: number, power: number): Vec3 {
    return Ball.shotVelocity(yaw, power);
  }
  shoot(yaw: number, power: number): boolean {
    return this.ball.shoot(yaw, power);
  }

  /** Advances exactly one fixed step (1/60 s). */
  step(): StepEvents {
    this.tick++;
    this.loaded.moveHazards(this.tick);
    applyZoneHazards(this.hole.hazards, this.tick, [this.ball]);
    this.ball.prepare();
    this.world.step();
    return this.ball.afterStep();
  }

  /** The ball itself (gadget effects and zone hazards act on it). */
  get ballRef(): Ball {
    return this.ball;
  }

  /** Releases the Rapier world (WASM memory). */
  dispose(): void {
    this.world.free();
  }
}

export interface ShotPreview {
  /** Ball-centre positions sampled every `sampleEvery` steps, from the start up to the first bounce. */
  points: Vec3[];
  /** Whether the shot would be holed before landing. */
  holed: boolean;
}

/**
 * Cheap aim preview: re-uses a scratch `GolfSim` for the same hole (never the live one), places
 * the ball where the real one is, fires the shot and records the path until the first bounce off a
 * wall or bumper, the cup, running out of speed, or `maxSteps`. Roughly 0.1 ms per step for these small courses.
 */
export function previewShot(
  scratch: GolfSim,
  from: Vec3,
  yaw: number,
  power: number,
  maxSteps = 120,
  sampleEvery = 3,
): ShotPreview {
  scratch.teleport(from);
  scratch.shoot(yaw, power);
  const points: Vec3[] = [scratch.position()];
  const v0 = scratch.velocity();
  let holed = false;
  for (let i = 1; i <= maxSteps; i++) {
    const ev = scratch.step();
    if (i % sampleEvery === 0) points.push(scratch.position());
    if (ev.holed) {
      holed = true;
      break;
    }
    if (ev.outOfBounds) break;
    // Ends the preview at the first bounce off a wall/bumper (heading changed a lot) or when slow.
    const v = scratch.velocity();
    const hs = Math.hypot(v[0], v[2]);
    if (hs < 0.4) break;
    if ((v[0] * v0[0] + v[2] * v0[2]) / (hs * Math.hypot(v0[0], v0[2])) < 0.6) break;
  }
  scratch.teleport(from);
  return { points, holed };
}
