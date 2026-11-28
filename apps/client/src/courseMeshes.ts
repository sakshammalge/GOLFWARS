import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  DoubleSide,
  IcosahedronGeometry,
  TorusGeometry,
} from 'three';
import { STAMINA } from '@golfwars/shared';
import { createCrateMesh } from './gadgetMeshes.js';
import {
  pieceBoxes,
  pieceQuaternion,
  resolveSize,
  resolveSurface,
  type Bounds,
  type Hole,
  type Surface,
} from '@golfwars/courses';

/** Flat colours per surface: wood tabletop, felt placemats, sugar spilled on the table. */
export const SURFACE_COLORS: Record<Surface, number> = {
  wood: 0xc08a52,
  felt: 0x3f9d7c,
  sugar: 0xf4ecd6,
};
const WALL_COLOR = 0x7b4f2d;
const BUMPER_COLOR = 0xe2514a;
const PIT_COLOR = 0x2b1b14;
const BRASS_COLOR = 0xd9a441;

const materials = new Map<number, MeshStandardMaterial>();
function mat(color: number): MeshStandardMaterial {
  let m = materials.get(color);
  if (!m) {
    m = new MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, metalness: 0 });
    materials.set(color, m);
  }
  return m;
}

/** A built hole: the meshes plus its gadget crates in hole order (index = bit in the crate mask). */
export type HoleGroup = Group & { crates: Group[] };

/**
 * Builds simple flat-colour Three.js meshes from the same hole data (and the same piece
 * transforms and box layout) that the physics loader uses, so visuals and colliders match.
 */
export function buildHoleMeshes(hole: Hole, opts: { crates?: boolean } = {}): HoleGroup {
  const group = new Group() as HoleGroup;
  group.name = `hole-${hole.id}`;
  group.crates = [];

  for (const piece of hole.pieces) {
    if (piece.type === 'crate') {
      // Gadget crates only exist in online matches; the caller shows and animates them.
      if (opts.crates) {
        const crate = createCrateMesh(resolveSize(piece)[0]);
        crate.position.set(...piece.position);
        group.add(crate);
        group.crates.push(crate);
      }
      continue;
    }
    const q = pieceQuaternion(piece);
    const holder = new Group();
    holder.position.set(...piece.position);
    holder.quaternion.set(...q);
    group.add(holder);

    if (piece.type === 'windingPost') {
      group.remove(holder);
      group.add(buildWindingPost(piece.position, resolveSize(piece)));
      continue;
    }

    if (piece.type === 'bumper') {
      const [d, h] = resolveSize(piece);
      const m = new Mesh(
        new CylinderGeometry(d / 2, d / 2, h, 20),
        mat(piece.color ?? BUMPER_COLOR),
      );
      m.castShadow = m.receiveShadow = true;
      holder.add(m);
      continue;
    }

    const surfaceColor =
      piece.color ?? (piece.type === 'wall' ? WALL_COLOR : SURFACE_COLORS[resolveSurface(piece)]);
    if (piece.look === 'teapot') addTeapot(holder, resolveSize(piece));
    for (const box of pieceBoxes(piece)) {
      const m = new Mesh(
        new BoxGeometry(box.half[0] * 2, box.half[1] * 2, box.half[2] * 2),
        mat(box.role === 'pit' ? PIT_COLOR : surfaceColor),
      );
      m.position.set(...box.center);
      m.castShadow = m.receiveShadow = true;
      holder.add(m);
    }
  }

  group.add(buildFlag(hole));
  return group;
}

function buildFlag(hole: Hole): Group {
  const flag = new Group();
  const [cx, cy, cz] = hole.cup.position;
  flag.position.set(cx, cy, cz - 0.45);
  const pole = new Mesh(new CylinderGeometry(0.025, 0.025, 1.4, 8), mat(0xf5f5f5));
  pole.position.y = 0.7;
  const cloth = new Mesh(new ConeGeometry(0.28, 0.5, 3), mat(0xffd23f));
  cloth.rotation.z = -Math.PI / 2;
  cloth.position.set(0.25, 1.15, 0);
  for (const m of [pole, cloth]) m.castShadow = true;
  flag.add(pole, cloth);
  return flag;
}

/** A brass Winding Post: base, pole and a big key on top, plus a ring on the floor showing the rewind radius. */
function buildWindingPost(position: readonly number[], size: readonly number[]): Group {
  const [d, h] = size as [number, number, number];
  const post = new Group();
  post.position.set(position[0]!, position[1]! - h / 2, position[2]!);
  const brass = new MeshStandardMaterial({
    color: BRASS_COLOR,
    flatShading: true,
    roughness: 0.45,
    metalness: 0.15,
    emissive: BRASS_COLOR,
    emissiveIntensity: 0.15,
  });
  const base = new Mesh(new CylinderGeometry(d * 0.75, d * 0.85, 0.18, 8), brass);
  base.position.y = 0.09;
  const pole = new Mesh(new CylinderGeometry(d * 0.2, d * 0.28, h - 0.3, 8), brass);
  pole.position.y = 0.18 + (h - 0.3) / 2;
  const key = new Group();
  key.position.y = h - 0.05;
  const wingA = new Mesh(new BoxGeometry(0.7, 0.16, 0.06), brass);
  const wingB = new Mesh(new BoxGeometry(0.16, 0.5, 0.06), brass);
  wingB.position.y = 0.08;
  key.add(wingA, wingB);
  key.rotation.y = 0.5;
  const ring = new Mesh(
    new RingGeometry(STAMINA.postRadius - 0.06, STAMINA.postRadius, 48),
    new MeshBasicMaterial({
      color: BRASS_COLOR,
      transparent: true,
      opacity: 0.55,
      side: DoubleSide,
      depthWrite: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.015;
  post.add(base, pole, key, ring);
  for (const m of [base, pole, wingA, wingB]) m.castShadow = m.receiveShadow = true;
  return post;
}

/** A porcelain teapot silhouette on top of a big box: spout, handle, lid and knob (scenery only). */
function addTeapot(holder: Group, size: readonly number[]): void {
  const [w, h, d] = size as [number, number, number];
  const china = mat(0xf2f0ea);
  const blue = mat(0x3b6fb5);
  const lid = new Mesh(new CylinderGeometry(w * 0.2, w * 0.26, 0.5, 12), china);
  lid.position.set(0, h / 2 + 0.25, 0);
  const knob = new Mesh(new IcosahedronGeometry(0.22, 0), blue);
  knob.position.set(0, h / 2 + 0.62, 0);
  const spout = new Mesh(new CylinderGeometry(0.28, 0.5, 2.4, 8), china);
  spout.position.set(w / 2 + 0.7, 0.3, 0);
  spout.rotation.z = -0.9;
  const handle = new Mesh(new TorusGeometry(1.1, 0.25, 6, 12), china);
  handle.position.set(-w / 2 - 0.5, 0.3, 0);
  handle.rotation.y = Math.PI / 2;
  const band = new Mesh(new BoxGeometry(w * 1.02, 0.35, d * 1.02), blue);
  band.position.set(0, 0.2, 0);
  for (const m of [lid, knob, spout, handle, band]) {
    m.castShadow = true;
    holder.add(m);
  }
}

/** Non-colliding table-top scenery just outside the course so the Big House feels big. */
export function buildScenery(hole: Hole, b: Bounds): Group {
  const g = new Group();
  g.name = 'scenery';
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const hx = (b.maxX - b.minX) / 2 + 5;
  const hz = (b.maxZ - b.minZ) / 2 + 5;
  const add = (m: Mesh, x: number, z: number, y = b.minY - 0.5): void => {
    m.position.set(cx + x, y + (m.userData.h as number) / 2, cz + z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  const cyl = (r: number, h: number, c: number, seg = 16): Mesh => {
    const m = new Mesh(new CylinderGeometry(r, r, h, seg), mat(c));
    m.userData.h = h;
    return m;
  };
  const box = (w: number, h: number, d: number, c: number, ry = 0): Mesh => {
    const m = new Mesh(new BoxGeometry(w, h, d), mat(c));
    m.userData.h = h;
    m.rotation.y = ry;
    return m;
  };
  const ball = (r: number, c: number): Mesh => {
    const m = new Mesh(new IcosahedronGeometry(r, 1), mat(c));
    m.userData.h = r * 2;
    return m;
  };
  switch (hole.theme) {
    case 'placemat':
      add(box(1.2, 0.25, 9, 0xc9d1d9, 0.1), -hx - 1.5, 0); // fork and knife
      add(box(1, 0.25, 10, 0xc9d1d9, -0.05), hx + 1.5, 0);
      add(cyl(1.3, 3.2, 0xf2f0ea), -hx - 3, -hz + 2); // salt
      add(cyl(1.3, 3.2, 0x333840), hx + 3.5, -hz + 1); // pepper
      add(ball(1.4, 0xd9534f), hx + 3, hz - 2); // apple
      break;
    case 'cutlery':
      add(cyl(2.2, 6, 0x9fd3f2, 20), -hx - 3, -6); // glass
      add(cyl(2.2, 6, 0x9fd3f2, 20), hx + 3, 8);
      add(cyl(3.5, 0.5, 0xf2f0ea, 24), -hx - 4, 10); // plate
      add(box(3, 1.4, 3, 0xf2d16b), hx + 4, -9);
      break;
    case 'cereal':
      add(box(3, 7, 1.6, 0xe8a33c, 0.3), -hx - 3, -4);
      add(box(3, 8, 1.6, 0x3b82c4, -0.2), hx + 3, 4);
      add(cyl(1.6, 2.5, 0xf2f0ea), hx + 4, -10); // bowl
      add(box(2.4, 5, 2.4, 0xf2f0ea), -hx - 3.5, 10); // milk carton
      break;
    case 'sugar':
      add(box(2.4, 2.4, 2.4, 0xf7f3ea, 0.3), -hx - 2, 4);
      add(box(2, 2, 2, 0xf7f3ea, 0.6), hx + 2, -8);
      add(cyl(1.8, 3.5, 0xd9a441), hx + 3.5, 8); // sugar jar
      add(box(1, 0.3, 7, 0xc9d1d9, 0.1), -hx - 4, -9); // teaspoon
      break;
    case 'fruitbowl':
      add(ball(1.5, 0xd9534f), -hx - 2, -3);
      add(ball(1.3, 0xf2c230), hx + 2, 3);
      add(ball(1.4, 0x8cc152), 2, hz + 1.5);
      add(box(5, 0.5, 2, 0xf2d16b, 0.2), -2, -hz - 2); // banana-ish
      break;
    case 'teapot':
      add(cyl(1.3, 3, 0xf2f0ea), -hx - 3, 6); // cup
      add(cyl(1.3, 3, 0xf2f0ea), hx + 3, -4);
      add(box(1, 0.3, 8, 0xc9d1d9, 0.1), hx + 4.5, 6);
      break;
    default:
      break;
  }
  return g;
}
