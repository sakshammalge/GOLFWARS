// Generates the six Kitchen Table hole files (packages/courses/holes/kt*.json) from compact
// layout code: floors as rectangles, walls traced around them automatically, ramps from
// (run, rise), the banked fruit-bowl ring from a loop. Run: node tools/gen-kitchen-table.mjs
// The JSON it writes is the source of truth (and is what the game loads); this script only saves
// typing and keeps walls flush with floors. See docs/COURSES.md.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../packages/courses/holes/', import.meta.url));
const r4 = (n) => Math.round(n * 10000) / 10000;
const DEG = Math.PI / 180;
const WALL_T = 0.3;
const WALL_UP = 1.2; // wall top above the floor top
const CELL = 0.5;

// ----------------------------------------------------------------------------------- builder
class Builder {
  constructor() {
    this.rects = []; // flat floors / ramps that take part in auto walls
    this.pieces = [];
    this.extraWalls = [];
  }
  /** Flat floor rectangle. opts: surface, top, walls (default true), color, look. */
  floor(x0, x1, z0, z1, o = {}) {
    this.rects.push({ x0, x1, z0, z1, top: o.top ?? 0, walls: o.walls !== false, ramp: null });
    this.pieces.push({
      type: 'floor',
      position: [r4((x0 + x1) / 2), r4((o.top ?? 0) - 0.2), r4((z0 + z1) / 2)],
      rotation: 0,
      size: [r4(x1 - x0), 0.4, r4(z1 - z0)],
      surface: o.surface ?? 'felt',
      ...(o.color !== undefined ? { color: o.color } : {}),
      ...(o.look ? { look: o.look } : {}),
    });
  }
  /**
   * A floor rectangle with rectangular patches of another surface cut into it (no overlapping
   * slabs, so no z-fighting): the rectangle is cut along every patch edge and neighbours re-merged.
   */
  floorPatched(x0, x1, z0, z1, base, patches) {
    const xs = [...new Set([x0, x1, ...patches.flatMap((p) => [p.x0, p.x1])])].sort(
      (a, b) => a - b,
    );
    const zs = [...new Set([z0, z1, ...patches.flatMap((p) => [p.z0, p.z1])])].sort(
      (a, b) => a - b,
    );
    for (let j = 0; j + 1 < zs.length; j++) {
      let run = null;
      for (let i = 0; i + 1 < xs.length; i++) {
        const cx = (xs[i] + xs[i + 1]) / 2;
        const cz = (zs[j] + zs[j + 1]) / 2;
        const patch = patches.find((p) => cx > p.x0 && cx < p.x1 && cz > p.z0 && cz < p.z1);
        const o = patch ? patch.opts : base;
        if (run && run.o === o) run.x1 = xs[i + 1];
        else {
          if (run) this.floor(run.x0, run.x1, zs[j], zs[j + 1], run.o);
          run = { x0: xs[i], x1: xs[i + 1], o };
        }
      }
      if (run) this.floor(run.x0, run.x1, zs[j], zs[j + 1], run.o);
    }
  }
  /** A floor rectangle with the cup piece in it: the rest is filled with four strips. */
  floorWithCup(x0, x1, z0, z1, cx, cz, cw, cd, o = {}) {
    const top = o.top ?? 0;
    const hx = cx - cw / 2;
    const gx = cx + cw / 2;
    const hz = cz - cd / 2;
    const gz = cz + cd / 2;
    if (hx > x0) this.floor(x0, hx, z0, z1, o);
    if (gx < x1) this.floor(gx, x1, z0, z1, o);
    if (hz > z0) this.floor(hx, gx, z0, hz, o);
    if (gz < z1) this.floor(hx, gx, gz, z1, o);
    this.rects.push({ x0: hx, x1: gx, z0: hz, z1: gz, top, walls: true, ramp: null });
    this.pieces.push({
      type: 'cup',
      position: [r4(cx), r4(top - 0.2), r4(cz)],
      rotation: 0,
      size: [cw, 0.4, cd],
      surface: o.surface ?? 'felt',
    });
    this.cup = [r4(cx), r4(top), r4(cz)];
  }
  /** Ramp over the rectangle; `up` is the uphill direction ('n' = -z, 's' = +z, 'e' = +x, 'w' = -x). */
  ramp(x0, x1, z0, z1, up, y0, y1, o = {}) {
    const horizontal = up === 'n' || up === 's';
    const run = horizontal ? z1 - z0 : x1 - x0;
    const width = horizontal ? x1 - x0 : z1 - z0;
    const rise = y1 - y0;
    const slope = Math.atan2(rise, run);
    const len = Math.hypot(run, rise);
    const d = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[up];
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    const th = 0.4;
    // Slab centre = middle of the top surface pushed down along the surface normal.
    const cx = mx + Math.sin(slope) * (th / 2) * d[0];
    const cz = mz + Math.sin(slope) * (th / 2) * d[1];
    const cy = (y0 + y1) / 2 - Math.cos(slope) * (th / 2);
    this.rects.push({ x0, x1, z0, z1, top: Math.min(y0, y1), walls: true, ramp: [y0, y1] });
    this.pieces.push({
      type: 'ramp',
      position: [r4(cx), r4(cy), r4(cz)],
      rotation: r4(Math.atan2(d[0], d[1]) / DEG),
      size: [r4(width), th, r4(len)],
      surface: o.surface ?? 'felt',
      slope: r4(slope / DEG),
      ...(o.color !== undefined ? { color: o.color } : {}),
    });
  }
  wall(cx, cz, w, d, o = {}) {
    const base = o.base ?? -0.2;
    const topY = o.topY ?? WALL_UP;
    this.pieces.push({
      type: 'wall',
      position: [r4(cx), r4((base + topY) / 2), r4(cz)],
      rotation: o.rotation ?? 0,
      size: [r4(w), r4(topY - base), r4(d)],
      surface: 'wood',
      ...(o.color !== undefined ? { color: o.color } : {}),
      ...(o.look ? { look: o.look } : {}),
    });
  }
  /** Wall from x0..x1, z0..z1 (an axis aligned box). */
  box(x0, x1, z0, z1, o = {}) {
    this.wall((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, o);
  }
  crate(x, top, z) {
    this.pieces.push({ type: 'crate', position: [x, r4(top + 0.3), z], rotation: 0 });
  }
  post(x, top, z) {
    this.pieces.push({
      type: 'windingPost',
      position: [x, r4(top + 0.6), z],
      rotation: 0,
      size: [0.4, 1.2, 0.4],
      surface: 'wood',
    });
  }
  bumper(x, top, z, d = 0.8, color) {
    this.pieces.push({
      type: 'bumper',
      position: [x, r4(top + 0.3), z],
      rotation: 0,
      size: [d, 0.6, d],
      surface: 'wood',
      ...(color !== undefined ? { color } : {}),
    });
  }
  /** Walls around the union of the rectangles wherever a wall-bearing cell touches empty space. */
  autoWalls(o = {}) {
    const cells = new Map();
    const key = (i, j) => `${i},${j}`;
    for (const r of this.rects) {
      for (let i = Math.round(r.x0 / CELL); i < Math.round(r.x1 / CELL); i++)
        for (let j = Math.round(r.z0 / CELL); j < Math.round(r.z1 / CELL); j++) {
          if (cells.has(key(i, j))) continue;
          const lo = r.ramp ? Math.min(...r.ramp) : r.top;
          const hi = r.ramp ? Math.max(...r.ramp) : r.top;
          cells.set(key(i, j), { walls: r.walls, y0: lo - 0.2, y1: hi + WALL_UP });
        }
    }
    const runs = (horizontal) => {
      // Collect edge cells, then merge consecutive ones with the same outward side and height.
      const edges = [];
      for (const [k, c] of cells) {
        if (!c.walls) continue;
        const [i, j] = k.split(',').map(Number);
        const sides = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
        for (const [di, dj] of sides) {
          if (cells.has(key(i + di, j + dj))) continue;
          if (horizontal === (dj !== 0)) edges.push({ i, j, di, dj, c });
        }
      }
      return edges;
    };
    for (const horizontal of [true, false]) {
      const edges = runs(horizontal);
      // Group by line and outward side, then merge along the line.
      const groups = new Map();
      for (const e of edges) {
        const line = horizontal ? e.j : e.i;
        const along = horizontal ? e.i : e.j;
        const side = horizontal ? e.dj : e.di;
        const g = `${line}|${side}|${e.c.y0}|${e.c.y1}`;
        if (!groups.has(g)) groups.set(g, { line, side, y0: e.c.y0, y1: e.c.y1, along: [] });
        groups.get(g).along.push(along);
      }
      for (const g of groups.values()) {
        g.along.sort((a, b) => a - b);
        let start = g.along[0];
        let prev = start;
        const flush = (s, e) => {
          const a0 = s * CELL;
          const a1 = (e + 1) * CELL;
          // The cell's edge line, pushed outward by half a wall thickness.
          const lineCoord = (g.line + (g.side > 0 ? 1 : 0)) * CELL + g.side * (WALL_T / 2);
          if (horizontal)
            this.wall((a0 + a1) / 2, lineCoord, a1 - a0, WALL_T, { base: g.y0, topY: g.y1, ...o });
          else
            this.wall(lineCoord, (a0 + a1) / 2, WALL_T, a1 - a0, { base: g.y0, topY: g.y1, ...o });
        };
        for (let n = 1; n < g.along.length; n++) {
          if (g.along[n] !== prev + 1) {
            flush(start, prev);
            start = g.along[n];
          }
          prev = g.along[n];
        }
        flush(start, prev);
      }
    }
  }
  build(meta) {
    const order = { floor: 0, ramp: 1, cup: 2, wall: 3, bumper: 4, windingPost: 5, crate: 6 };
    const pieces = [...this.pieces].sort((a, b) => order[a.type] - order[b.type]);
    return {
      id: meta.id,
      name: meta.name,
      par: meta.par,
      theme: meta.theme,
      tee: meta.tee,
      startYaw: r4(meta.startYaw),
      pieces,
      cup: { position: this.cup },
      hazards: meta.hazards ?? [],
      route: meta.route,
    };
  }
}

const yawToward = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[1] - from[1])) / DEG;
const save = (file, hole) => writeFileSync(out + file, JSON.stringify(hole, null, 2) + '\n');

// Palette (hex): table-top household objects.
const C = {
  placemat: 0xc8423a,
  mat2: 0xe9d9b8,
  steel: 0xc9d1d9,
  steelDark: 0x8e99a6,
  box1: 0xe8a33c,
  box2: 0x3b82c4,
  box3: 0xd9534f,
  sugar: 0xf7f3ea,
  porcelain: 0xf2f0ea,
  teal: 0x3aa6a0,
  fruit: 0xf08a2c,
};

// ------------------------------------------------------------------------- 1 Placemat Opener
{
  const b = new Builder();
  b.floor(-2, 2, 2, 10, { color: C.placemat });
  b.floor(-2, 2, -7, 2, { color: C.placemat });
  b.floorWithCup(-2, 2, -10, -7, 0, -8.5, 2, 2, { color: C.placemat });
  b.floor(2, 5, 3, 6, { color: C.mat2 }); // east alcove (crate)
  b.floor(-5, -2, 0, 3, { color: C.mat2 }); // west alcove (post)
  b.autoWalls({ color: 0x8a5a36 });
  b.bumper(-0.9, 0, -1, 0.8, C.box3);
  b.bumper(0.9, 0, -4, 0.8, C.box2);
  b.crate(4, 0, 4.5);
  b.post(-3.5, 0, 1.5);
  const tee = [0, 0, 8];
  save(
    'kt1-placemat-opener.json',
    b.build({
      id: 'kt-1',
      name: 'Placemat Opener',
      par: 3,
      theme: 'placemat',
      tee,
      startYaw: 0,
      route: [
        [0, 8],
        [0, 0],
        [0, -6],
        [0, -7.5],
      ],
    }),
  );
}

// ------------------------------------------------------------------------ 2 Cutlery Crossing
{
  const b = new Builder();
  // Tee platform, the gap (z -4..6), the far platform with the cup.
  b.floor(-4, 4, 6, 11, { surface: 'wood', color: C.mat2 });
  b.floor(-4, 4, -8, -4, { surface: 'wood', color: C.mat2 });
  b.floorWithCup(-4, 4, -14, -8, 0, -11, 4, 2, { surface: 'felt', color: C.placemat });
  // Bridges: spoon (safe, rails), fork (narrow, no rails) and the knife (a hazard, below).
  b.floor(-3.5, -1.5, -4, 6, { surface: 'wood', color: C.steel, walls: false, look: 'spoon' });
  b.floor(1.5, 3, -4, 6, { surface: 'wood', color: C.steelDark, walls: false, look: 'fork' });
  b.autoWalls({ color: 0x8a5a36 });
  b.box(-3.6, -3.4, -4, 6, { topY: 0.45, color: C.steel });
  b.box(-1.6, -1.4, -4, 6, { topY: 0.45, color: C.steel });
  // Butter-dish island off the fork bridge (a crate, no walls: a risky detour).
  b.floor(3, 4.5, 0, 1, { surface: 'wood', color: C.steelDark, walls: false });
  b.floor(4.5, 6.5, -1, 2, { surface: 'wood', color: 0xf2d16b, walls: false });
  b.crate(5.5, 0, 0.5);
  b.crate(-3, 0, 9.5);
  b.post(3, 0, -6.5);
  const tee = [0, 0, 9];
  save(
    'kt2-cutlery-crossing.json',
    b.build({
      id: 'kt-2',
      name: 'Cutlery Crossing',
      par: 3,
      theme: 'cutlery',
      tee,
      startYaw: 0,
      hazards: [
        {
          kind: 'tilter',
          id: 'knife',
          position: [0, -0.1, 1],
          rotation: 0,
          size: [0.9, 0.2, 10.4],
          axis: 'x',
          amplitudeDeg: 4,
          periodSeconds: 5,
          phase: 0,
          surface: 'wood',
          color: 0xe6edf3,
          look: 'knife',
        },
      ],
      route: [
        [0, 9],
        [-2.5, 6.5],
        [-2.5, -4.5],
        [0, -8],
        [0, -9.8],
      ],
    }),
  );
}

// ---------------------------------------------------------------------- 3 Cereal Box Canyon
{
  const b = new Builder();
  const y1 = 1.3;
  b.floor(-2, 2, 4, 10, { surface: 'wood', color: C.box1 });
  b.ramp(-2, 2, -1.5, 4, 'n', 0, y1, { surface: 'wood', color: C.box1 });
  b.floor(-2, 2, -8, -1.5, { top: y1, surface: 'felt', color: C.box2 });
  b.floor(2, 5, -6, -3, { top: y1, surface: 'felt', color: C.box3 }); // side shelf (crate)
  b.ramp(-2, 2, -13.5, -8, 's', 0, y1, { surface: 'wood', color: C.box1 });
  b.floor(-5, -2, -19, -15, { surface: 'felt', color: C.box3 }); // west alcove
  b.floorWithCup(-2, 8.5, -19.5, -13.5, 6, -16.5, 3, 3, { surface: 'felt', color: C.box2 });
  b.autoWalls({ color: 0xb9792f });
  b.crate(3.5, y1, -4.5);
  b.crate(-4, 0, -17);
  b.post(-1, 0, -14.8);
  save(
    'kt3-cereal-box-canyon.json',
    b.build({
      id: 'kt-3',
      name: 'Cereal Box Canyon',
      par: 5,
      theme: 'cereal',
      tee: [0, 0, 8],
      startYaw: 0,
      hazards: [
        {
          kind: 'popper',
          id: 'toaster',
          position: [0, y1, -4.5],
          rotation: 0,
          footprint: [3.2, 1.6],
          periodSeconds: 4,
          popSpeed: 7,
          warnSeconds: 1,
          phase: 0,
          look: 'toaster',
        },
      ],
      route: [
        [0, 8],
        [0, 3],
        [0, -3],
        [0, -9],
        [0, -14.5],
        [3, -15.5],
        [4.8, -16.5],
      ],
    }),
  );
}

// ---------------------------------------------------------------------- 4 Sugar Cube Maze
{
  const b = new Builder();
  const felt = { surface: 'felt', color: 0xe3d5b5 };
  const sugar = { surface: 'sugar', color: C.sugar };
  // Four chambers separated by sugar-cube walls with alternating gaps; sugar patches slow the ball.
  const patch = (x0, x1, z0, z1) => ({ x0, x1, z0, z1, opts: sugar });
  b.floorPatched(-5, 5, 4.5, 10, felt, [patch(-1, 1, 6.5, 9)]);
  b.floorPatched(-5, 5, -1.5, 4.5, felt, [patch(2, 5, 0.5, 3.5)]);
  b.floorPatched(-5, 5, -7.5, -1.5, felt, [patch(-5, -2, -6, -3)]);
  b.floorWithCup(-5, 5, -14, -7.5, 3, -11.5, 3, 3, felt);
  b.floor(-8, -5, 6, 9, { ...felt, color: C.mat2 }); // west alcove (crate)
  b.floor(5, 8, -6, -3, { ...felt, color: C.mat2 }); // east alcove (crate)

  b.autoWalls({ color: C.sugar });
  // inner cube walls (gap east, west, east)
  b.box(-5, 1.5, 4.2, 4.8, { color: C.sugar, look: 'cube' });
  b.box(-1.5, 5, -1.8, -1.2, { color: C.sugar, look: 'cube' });
  b.box(-5, 1.5, -7.8, -7.2, { color: C.sugar, look: 'cube' });
  b.crate(-6.5, 0, 7.5);
  b.crate(6.5, 0, -4.5);
  b.post(-3.5, 0, 1.5);
  const hole = b.build({
    id: 'kt-4',
    name: 'Sugar Cube Maze',
    par: 5,
    theme: 'sugar',
    tee: [-3, 0, 8],
    startYaw: yawToward([-3, 8], [3.2, 4]),
    hazards: [
      {
        kind: 'slider',
        id: 'sugar-wall',
        position: [-1, 0.6, -4.5],
        rotation: 0,
        size: [1.6, 1.2, 1.6],
        travel: [7, 0, 0],
        periodSeconds: 6,
        phase: 0,
        surface: 'wood',
        color: C.sugar,
        look: 'cube',
      },
    ],
    route: [
      [-3, 8],
      [3.2, 6],
      [3.2, 3],
      [-3.2, 0.5],
      [-3.2, -3],
      [3.2, -6],
      [3.2, -9],
      [3, -10.2],
    ],
  });
  save('kt4-sugar-cube-maze.json', hole);
}

// ---------------------------------------------------------------------- 5 Fruit Bowl Loop
{
  const b = new Builder();
  const R = 7;
  const WIDTH = 3.6;
  const step = 15 * DEG;
  const chord = 2 * R * Math.sin(step / 2);
  const banks = [0, 5, 10, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 10, 5, 0, 0, 0];
  const lastSeg = banks.length - 1; // 20
  const cupSeg = 19;
  const pos = (i, r) => [r * Math.cos(-i * step), r * Math.sin(-i * step)];
  const segYaw = (i) => 180 + i * 15; // 180 - theta, theta = -15 i
  for (let i = 0; i <= lastSeg; i++) {
    const [x, z] = pos(i, R);
    const flat = banks[i] === 0;
    if (i === cupSeg) {
      b.pieces.push({
        type: 'cup',
        position: [r4(x), -0.2, r4(z)],
        rotation: segYaw(i),
        size: [WIDTH, 0.4, r4(chord + 0.3)],
        surface: 'felt',
      });
      b.cup = [r4(x), 0, r4(z)];
      continue;
    }
    b.pieces.push({
      type: 'floor',
      position: [r4(x), -0.2, r4(z)],
      rotation: segYaw(i),
      size: [WIDTH, 0.4, r4(chord + (flat ? 0.02 : 0.3))],
      surface: flat ? 'felt' : 'wood',
      ...(banks[i] ? { bank: -banks[i] } : {}),
      color: i % 2 ? 0xf08a2c : 0xe0761a,
    });
  }
  // Island in the middle (crates, a winding post) joined to the flat tee pad by a wing.
  b.floor(-3.5, 5.25, -0.9, 0.9, { surface: 'felt', color: 0x8cc152, walls: false });
  b.floor(-3.5, 1.5, -3.5, -0.9, { surface: 'felt', color: 0x8cc152, walls: false });
  b.floor(-3.5, 1.5, 0.9, 3.5, { surface: 'felt', color: 0x8cc152, walls: false });
  // Walls: outer rim all round, inner fence except by the wing; end walls.
  const wallRing = (i, r, o) => {
    const [x, z] = pos(i, r);
    b.pieces.push({
      type: 'wall',
      position: [r4(x), 0.4, r4(z)],
      rotation: segYaw(i),
      size: [0.3, 2.6, r4(chord + 0.35)],
      surface: 'wood',
      color: o,
    });
  };
  for (let i = 0; i <= lastSeg; i++) {
    wallRing(i, R + WIDTH / 2 + 0.1, 0x7a4a2a);
    if (i > 1) wallRing(i, R - WIDTH / 2 - 0.1, 0x7a4a2a);
  }
  // Inner fence for the two tee-pad segments, either side of the wing (z beyond +-0.9).
  for (const sgn of [1, -1]) {
    b.pieces.push({
      type: 'wall',
      position: [r4(R - WIDTH / 2 - 0.1), 0.4, sgn * 1.4],
      rotation: 0,
      size: [0.3, 2.6, 1],
      surface: 'wood',
      color: 0x7a4a2a,
    });
  }
  const endWall = (theta, o) => {
    const x = R * Math.cos(theta);
    const z = R * Math.sin(theta);
    b.pieces.push({
      type: 'wall',
      position: [r4(x), 0.4, r4(z)],
      rotation: r4(90 - theta / DEG + 180),
      size: [0.3, 2.6, WIDTH + 0.6],
      surface: 'wood',
      color: o,
    });
  };
  endWall(7.5 * DEG + 0.15 / R, 0x7a4a2a); // behind the tee
  endWall(-lastSeg * step - 7.5 * DEG - 0.15 / R, 0x7a4a2a); // behind the last segment
  b.crate(-2, 0, 0);
  b.crate(0, 0, 2.5);
  b.post(2, 0, -1.8);
  const route = [];
  for (let i = 0; i <= 18; i++) route.push(pos(i, R).map(r4));
  route.push(pos(18.6, R).map(r4));
  const hole = b.build({
    id: 'kt-5',
    name: 'Fruit Bowl Loop',
    par: 4,
    theme: 'fruitbowl',
    tee: [R, 0, 0],
    startYaw: 0,
    hazards: [
      {
        kind: 'roller',
        id: 'orange',
        radius: 0.55,
        path: { type: 'circle', center: [0, 0.55, 0], radius: R },
        periodSeconds: 15,
        phase: 0.15,
        reverse: true,
        color: 0xff8c1a,
        look: 'orange',
      },
    ],
    route,
  });
  save('kt5-fruit-bowl-loop.json', hole);
}

// -------------------------------------------------------------------------- 6 Teapot Finale
{
  const b = new Builder();
  const y1 = 1.4;
  b.floor(-2, 2, 6, 12, { surface: 'felt', color: C.porcelain });
  b.floor(-2.5, 2.5, -8, 6, { surface: 'wood', color: 0xd9c3a0 });
  b.floor(-6, -2.5, 0, 3, { surface: 'felt', color: C.mat2 }); // west alcove (crate)
  b.floor(2.5, 6, 2, 5, { surface: 'felt', color: C.mat2 }); // east alcove (crate)
  b.floor(-6, -2.5, -10, -6.5, { surface: 'felt', color: C.mat2 }); // alcove with a post
  b.ramp(-2.5, 2.5, -14, -8, 'n', 0, y1, { surface: 'wood', color: 0xd9c3a0 });
  b.floorWithCup(-4.5, 4.5, -23, -14, 0, -19, 3, 3, { top: y1, surface: 'felt', color: C.teal });
  b.autoWalls({ color: 0x8a5a36 });
  // Teapot backdrop behind the saucer (a big porcelain body) with a spout towards the course.
  b.box(-4, 4, -27, -23.3, { base: -0.2, topY: y1 + 3, color: C.porcelain, look: 'teapot' });
  b.crate(-4.5, 0, 1.5);
  b.crate(4.5, 0, 3.5);
  b.crate(3.5, y1, -21.5);
  b.post(-4.5, 0, -8);
  save(
    'kt6-teapot-finale.json',
    b.build({
      id: 'kt-6',
      name: 'Teapot Finale',
      par: 4,
      theme: 'teapot',
      tee: [0, 0, 10],
      startYaw: 0,
      hazards: [
        {
          kind: 'gust',
          id: 'steam',
          position: [0, 0, -4],
          rotation: 0,
          footprint: [5, 4],
          dir: [1, 0],
          accel: 16,
          periodSeconds: 6,
          activeSeconds: 1.5,
          warnSeconds: 1.2,
          phase: 0,
          look: 'steam',
        },
      ],
      route: [
        [0, 10],
        [0, 3],
        [0, -7],
        [0, -13],
        [0, -16],
        [0, -17.4],
      ],
    }),
  );
}
console.log('wrote kt1..kt6');
