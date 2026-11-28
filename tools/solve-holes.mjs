// Brute-force "is this hole holeable?" solver. For each hole it beam-searches strokes (aim x power
// x waiting time, because hazards move with the tick) on the real shared physics, guided by a
// path-distance field to the cup, and writes the shortest solution it finds to
// packages/courses/solutions/solutions.json. CI replays those solutions (shared/src/holes.solve.test.ts)
// and fails if a hole is not holed within par + 2 strokes.
//
//   pnpm build:libs && node tools/solve-holes.mjs [holeId ...] [--refine]
//
// Slow on purpose (minutes for the hazard holes): it only runs when a hole changes.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GolfSim, initPhysics, replaySolution } from '../packages/shared/dist/index.js';
import {
  KITCHEN_TABLE,
  PRACTICE_HOLES,
  TUTORIAL_HOLE,
  resolveSize,
} from '../packages/courses/dist/src/index.js';

const file = fileURLToPath(
  new URL('../packages/courses/solutions/solutions.json', import.meta.url),
);
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const all = [...KITCHEN_TABLE, ...PRACTICE_HOLES, TUTORIAL_HOLE];
const holes = args.length ? all.filter((h) => args.includes(h.id)) : all;
await initPhysics();

const DEG = Math.PI / 180;
const CELL = 0.25;

function inFootprint(p, x, z, margin = 0) {
  const [w, , d] = resolveSize(p);
  const yaw = (p.rotation * Math.PI) / 180;
  const dx = x - p.position[0];
  const dz = z - p.position[2];
  const lx = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const lz = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  let ww = w;
  let dd = d;
  if (p.type === 'ramp') dd = d * Math.cos((p.slope ?? 12) * DEG);
  return Math.abs(lx) <= ww / 2 + margin && Math.abs(lz) <= dd / 2 + margin;
}

/** Path distance (m) from the cup over floors, around walls, bumpers and posts. */
function distanceField(hole) {
  const walk = (x, z) =>
    hole.pieces.some((p) => ['floor', 'cup', 'ramp'].includes(p.type) && inFootprint(p, x, z)) &&
    !hole.pieces.some(
      (p) => ['wall', 'bumper', 'windingPost'].includes(p.type) && inFootprint(p, x, z, 0.12),
    );
  const dist = new Map();
  const key = (i, j) => `${i},${j}`;
  const [cx, , cz] = hole.cup.position;
  const start = [Math.round(cx / CELL), Math.round(cz / CELL)];
  dist.set(key(...start), 0);
  // Dijkstra with a simple bucket queue (grid is small).
  let frontier = [start];
  const best = new Map([[key(...start), 0]]);
  const heap = [[0, start]];
  while (heap.length) {
    heap.sort((a, b) => b[0] - a[0]);
    const [d, [i, j]] = heap.pop();
    if (d > best.get(key(i, j))) continue;
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ni = i + di;
        const nj = j + dj;
        if (!walk(ni * CELL, nj * CELL)) continue;
        const nd = d + CELL * Math.hypot(di, dj);
        const k = key(ni, nj);
        if (nd < (best.get(k) ?? Infinity)) {
          best.set(k, nd);
          heap.push([nd, [ni, nj]]);
        }
      }
  }
  void frontier;
  void dist;
  return (x, z) => best.get(key(Math.round(x / CELL), Math.round(z / CELL))) ?? Infinity;
}

const POWERS = [0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 1];
const FINE_POWERS = [
  0.15, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.9, 1,
];

function flight(sim, pos, tick0, wait, yaw, power) {
  // Rewind to the parent state (ball at rest on `pos`, hazards at tick0), wait for real (a resting
  // ball can be pushed or popped by a hazard), then shoot.
  sim.tick = tick0;
  sim.loaded.setHazardsAt(tick0);
  sim.teleport(pos);
  for (let i = 0; i < wait; i++) {
    sim.step();
    if (sim.state !== 'resting') return null;
  }
  if (!sim.shoot(yaw, power)) return null;
  for (let i = 0; i < 60 * 14; i++) {
    const ev = sim.step();
    if (ev.outOfBounds) return null;
    if (ev.holed) return { holed: true, tick: sim.tick, pos: sim.position() };
    if (ev.rest) return { holed: false, tick: sim.tick, pos: sim.position() };
  }
  return null;
}

/** Exact replay check; if the last stroke just misses, try tiny variations of it. */
function verifyOrRepair(hole, strokes) {
  if (replaySolution(hole, strokes).holed) return strokes;
  const last = strokes[strokes.length - 1];
  for (const dw of [0, 1, -1, 3, -3, 8, -8])
    for (const dy of [0, 0.2, -0.2, 0.5, -0.5, 1, -1])
      for (const dp of [0, 0.03, -0.03, 0.08, -0.08]) {
        const wait = Math.max(0, last.wait + dw);
        const yaw = Math.round((last.yaw + dy * DEG) * 1e6) / 1e6;
        const power = Math.min(1, Math.max(0.05, Math.round((last.power + dp) * 1000) / 1000));
        const cand = [...strokes.slice(0, -1), { wait, yaw, power }];
        if (replaySolution(hole, cand).holed) return cand;
      }
  return null;
}

function search(hole) {
  const field = distanceField(hole);
  const sim = new GolfSim(hole);
  const hasHazard = hole.hazards.length > 0;
  const shifts = hasHazard ? Array.from({ length: 10 }, (_, i) => i * 36) : [0];
  const maxDepth = hole.par + 2;
  const tee = sim.teePosition();
  let beam = [{ pos: tee, tick: 0, strokes: [], d: field(tee[0], tee[2]) }];
  const [cx, , cz] = hole.cup.position;
  for (let depth = 1; depth <= maxDepth; depth++) {
    const next = [];
    let found = null;
    for (const node of beam) {
      const bearing = Math.atan2(-(cx - node.pos[0]), -(cz - node.pos[2]));
      const near = node.d < 9;
      const yaws = [];
      for (let y = 0; y < 360; y += near ? 6 : 5) yaws.push(y * DEG - Math.PI);
      if (near) for (let o = -14; o <= 14; o += 0.5) yaws.push(bearing + o * DEG);
      for (const yaw of yaws) {
        const fine =
          near &&
          Math.abs(Math.atan2(Math.sin(yaw - bearing), Math.cos(yaw - bearing))) <= 14.5 * DEG;
        for (const power of fine ? FINE_POWERS : POWERS) {
          for (const wait of shifts) {
            const r = flight(sim, node.pos, node.tick, wait, yaw, power);
            if (!r) continue;
            const strokes = [...node.strokes, { wait, yaw: Math.round(yaw * 1e6) / 1e6, power }];
            if (r.holed) {
              // Rewinding by teleport is not bit-identical to playing through, so a claimed
              // hole-out is re-checked on an exact replay (and nudged a little if it just misses).
              const ok = verifyOrRepair(hole, strokes);
              if (ok) {
                found = ok;
                break;
              }
              continue;
            }
            const d = field(r.pos[0], r.pos[2]);
            if (Number.isFinite(d)) next.push({ pos: r.pos, tick: r.tick, strokes, d });
          }
          if (found) break;
        }
        if (found) break;
      }
      if (found) break;
    }
    if (found) {
      sim.dispose();
      return found;
    }
    // Beam: best by distance, with distinct positions.
    next.sort((a, b) => a.d - b.d);
    beam = [];
    let tries = 0;
    for (const n of next) {
      if (beam.every((b) => Math.hypot(b.pos[0] - n.pos[0], b.pos[2] - n.pos[2]) > 0.75)) {
        // Rewinding by teleport is only approximate (hazards make ball timing matter), so each
        // beam node is replayed exactly and continues from its TRUE rest position and tick.
        const ex = replaySolution(hole, n.strokes);
        if (ex.holed || ex.outOfBounds > 0) continue;
        const d = field(ex.finalPos[0], ex.finalPos[2]);
        if (!Number.isFinite(d)) continue;
        beam.push({ pos: ex.finalPos, tick: ex.ticks, strokes: n.strokes, d });
      }
      if (beam.length >= 3 || ++tries > 60) break;
    }
    beam.sort((a, b) => a.d - b.d);
    console.log(
      `  ${hole.id}: stroke ${depth}: ${next.length} states, best ${beam[0]?.d.toFixed(1)} m`,
    );
    if (beam.length === 0) break;
  }
  sim.dispose();
  return null;
}

const found = {};
for (const hole of holes) {
  const t0 = Date.now();
  console.log(`solving ${hole.id} (${hole.name}, par ${hole.par})...`);
  const s = search(hole);
  if (!s) {
    console.log(`  NO SOLUTION within par + 2 (${hole.par + 2}) strokes`);
    continue;
  }
  const check = replaySolution(hole, s);
  console.log(
    `  found ${s.length} strokes in ${((Date.now() - t0) / 1000).toFixed(0)} s; replay: holed=${check.holed} strokes=${check.strokes}`,
  );
  if (check.holed) found[hole.id] = s;
  else console.log('  replay differs from search; not stored');
}
// Re-read just before writing so parallel runs for different holes can merge.
const solutions = { ...(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}), ...found };
const sorted = Object.fromEntries(Object.entries(solutions).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(file, JSON.stringify(sorted, null, 1) + '\n');
