import RAPIER from '@dimforge/rapier3d-compat';
import type { Collider, World } from '@dimforge/rapier3d-compat';
import { holeBounds, pieceBoxes, pieceQuaternion, type Bounds, type Quat } from './geometry.js';
import { hazardPose } from './hazards.js';
import {
  CUP_PIT_DEPTH,
  resolveSize,
  resolveSurface,
  type Hazard,
  type Hole,
  type Piece,
  type Surface,
  type Vec3,
} from './schema.js';

/** Contact material of a surface, handed in by the physics config (kept out of the course data). */
export interface SurfaceMaterial {
  friction: number;
  restitution: number;
}

export interface LoadOptions {
  surfaces: Record<Surface, SurfaceMaterial>;
  /** Restitution for walls and bumpers (bumpers get `bumperRestitution`). */
  wallRestitution: number;
  bumperRestitution: number;
}

/**
 * How hazards are put in a world. `dynamic`: kinematic bodies you move with
 * `LoadedHole.moveHazards(tick)` (the ball world). `static`: what Windups walk on (a tilter as a
 * flat plank; sliders and rollers do not exist). `none`: no hazard colliders at all.
 */
export type HazardMode = 'dynamic' | 'static' | 'none';

/** A kinematic hazard that exists in a world. */
export interface LoadedHazard {
  hazard: Hazard;
  body: RAPIER.RigidBody;
}

export interface LoadedHole {
  hole: Hole;
  bounds: Bounds;
  /** Sensor volume inside the cup pit. */
  cupSensor: Collider;
  /** Surface of every course collider, keyed by `Collider.handle`. */
  surfaceByCollider: Map<number, Surface>;
  /** Where the ball should be placed on the tee (ball centre = tee + radius up). */
  tee: Vec3;
  cup: Vec3;
  /**
   * Centres of the `windingPost` pieces. The post itself is a solid cylinder (the ball bounces off
   * it, Windups walk around it); how close you must stand to rewind is a shared gameplay number.
   */
  windingPosts: Vec3[];
  /** Gadget crate centres in hole order (crate pieces have no collider; the sim checks proximity). */
  crates: Vec3[];
  /** Kinematic hazards present in this world (dynamic mode only). */
  kinematic: LoadedHazard[];
  /** Moves every kinematic hazard to its pose at `tick` (call once per step, before stepping). */
  moveHazards(tick: number): void;
  /** Teleports every kinematic hazard to its pose at `tick` (no push; for tools and tests). */
  setHazardsAt(tick: number): void;
}

/**
 * Creates the static colliders of a hole in a Rapier world. Pure physics, no rendering, so the
 * server can use it unchanged. `RAPIER.init()` must have completed before calling.
 */
export function loadHoleIntoWorld(
  world: World,
  hole: Hole,
  opts: LoadOptions,
  mode: HazardMode = 'dynamic',
  startTick = 0,
): LoadedHole {
  const surfaceByCollider = new Map<number, Surface>();
  let cupSensor: Collider | null = null;
  const windingPosts: Vec3[] = [];
  const crates: Vec3[] = [];

  for (const piece of hole.pieces) {
    if (piece.type === 'crate') {
      crates.push([...piece.position]);
      continue;
    }
    const surface = resolveSurface(piece);
    const mat = opts.surfaces[surface];
    const restitution =
      piece.type === 'wall' || piece.type === 'windingPost'
        ? opts.wallRestitution
        : piece.type === 'bumper'
          ? opts.bumperRestitution
          : mat.restitution;
    const q = pieceQuaternion(piece);

    const add = (desc: RAPIER.ColliderDesc): Collider => {
      const c = world.createCollider(desc.setFriction(mat.friction).setRestitution(restitution));
      surfaceByCollider.set(c.handle, surface);
      return c;
    };

    if (piece.type === 'bumper' || piece.type === 'windingPost') {
      if (piece.type === 'windingPost') windingPosts.push([...piece.position]);
      const [d, h] = resolveSize(piece);
      add(
        RAPIER.ColliderDesc.cylinder(h / 2, d / 2)
          .setTranslation(...piece.position)
          .setRotation(toRapierQuat(q)),
      );
      continue;
    }

    for (const box of pieceBoxes(piece)) {
      const [wx, wy, wz] = localToWorld(piece, q, box.center);
      add(
        RAPIER.ColliderDesc.cuboid(...box.half)
          .setTranslation(wx, wy, wz)
          .setRotation(toRapierQuat(q)),
      );
    }

    if (piece.type === 'cup') {
      const [, h] = resolveSize(piece);
      // Sensor slab filling the pit (just under the rim) so a ball that drops in overlaps it.
      const half: Vec3 = [0.3, (CUP_PIT_DEPTH - 0.02) / 2, 0.3];
      const [sx, sy, sz] = localToWorld(piece, q, [0, h / 2 - 0.02 - half[1], 0]);
      const s = world.createCollider(
        RAPIER.ColliderDesc.cuboid(...half)
          .setTranslation(sx, sy, sz)
          .setRotation(toRapierQuat(q))
          .setSensor(true),
      );
      cupSensor = s;
    }
  }

  if (!cupSensor) throw new Error(`hole ${hole.id} has no cup piece`);

  const kinematic: LoadedHazard[] = [];
  if (mode !== 'none') {
    for (const hz of hole.hazards) {
      if (hz.kind === 'popper' || hz.kind === 'gust') continue;
      const dynamic = mode === 'dynamic';
      if (hz.kind !== 'tilter' && !dynamic) continue;
      const surface = hz.kind === 'roller' ? 'felt' : hz.surface;
      const mat = opts.surfaces[surface];
      const pose = hazardPose(hz, dynamic ? startTick : 0)!;
      if (!dynamic) {
        const hy = ((hz.kind === 'tilter' ? hz.rotation : 0) * Math.PI) / 360;
        pose.quat = [0, Math.sin(hy), 0, Math.cos(hy)]; // neutral: flat, yawed only
      }
      const body = world.createRigidBody(
        (dynamic ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.fixed())
          .setTranslation(...pose.pos)
          .setRotation(toRapierQuat(pose.quat)),
      );
      const shape =
        hz.kind === 'roller'
          ? RAPIER.ColliderDesc.ball(hz.radius)
          : RAPIER.ColliderDesc.cuboid(hz.size[0] / 2, hz.size[1] / 2, hz.size[2] / 2);
      const c = world.createCollider(
        shape
          .setFriction(mat.friction)
          .setRestitution(hz.kind === 'roller' ? 0.5 : opts.wallRestitution),
        body,
      );
      surfaceByCollider.set(c.handle, surface);
      if (dynamic) kinematic.push({ hazard: hz, body });
    }
  }
  const moveHazards = (tick: number): void => {
    for (const k of kinematic) {
      const pose = hazardPose(k.hazard, tick)!;
      k.body.setNextKinematicTranslation({ x: pose.pos[0], y: pose.pos[1], z: pose.pos[2] });
      k.body.setNextKinematicRotation(toRapierQuat(pose.quat));
    }
  };
  const setHazardsAt = (tick: number): void => {
    for (const k of kinematic) {
      const pose = hazardPose(k.hazard, tick)!;
      k.body.setTranslation({ x: pose.pos[0], y: pose.pos[1], z: pose.pos[2] }, true);
      k.body.setRotation(toRapierQuat(pose.quat), true);
      k.body.setNextKinematicTranslation({ x: pose.pos[0], y: pose.pos[1], z: pose.pos[2] });
      k.body.setNextKinematicRotation(toRapierQuat(pose.quat));
    }
  };
  return {
    kinematic,
    moveHazards,
    setHazardsAt,
    hole,
    bounds: holeBounds(hole),
    cupSensor,
    surfaceByCollider,
    tee: [...hole.tee],
    cup: [...hole.cup.position],
    windingPosts,
    crates,
  };
}

function toRapierQuat(q: Quat): { x: number; y: number; z: number; w: number } {
  return { x: q[0], y: q[1], z: q[2], w: q[3] };
}

/** Local-frame point of a piece to world coordinates. */
export function localToWorld(piece: Piece, q: Quat, v: Vec3): Vec3 {
  const [x, y, z] = v;
  const [qx, qy, qz, qw] = q;
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [
    piece.position[0] + x + qw * tx + (qy * tz - qz * ty),
    piece.position[1] + y + qw * ty + (qz * tx - qx * tz),
    piece.position[2] + z + qw * tz + (qx * ty - qy * tx),
  ];
}
