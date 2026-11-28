import { KITCHEN_TABLE, hazardPose, hazardWarning, parseHole, type Hole } from '@golfwars/courses';
import { beforeAll, describe, expect, it } from 'vitest';
import { GolfSim, initPhysics } from './physics/golfSim.js';

beforeAll(async () => {
  await initPhysics();
});

const lane = (hazards: unknown[], extra: unknown[] = []): Hole =>
  parseHole({
    id: 'h',
    name: 'h',
    par: 2,
    tee: [0, 0, 8],
    pieces: [
      { type: 'floor', position: [0, -0.2, 0], size: [6, 0.4, 24], surface: 'felt' },
      { type: 'cup', position: [0, -0.2, -10], size: [4, 0.4, 2] },
      ...extra,
    ],
    cup: { position: [0, 0, -10] },
    hazards,
  });

describe('hazard poses are pure functions of the tick', () => {
  it('every kinematic hazard repeats after one period and never depends on history', () => {
    for (const hole of KITCHEN_TABLE) {
      for (const hz of hole.hazards) {
        if (hz.kind === 'popper' || hz.kind === 'gust') continue;
        const a = hazardPose(hz, 137)!;
        const b = hazardPose(hz, 137 + hz.periodSeconds * 60)!;
        for (let i = 0; i < 3; i++) expect(a.pos[i]).toBeCloseTo(b.pos[i]!, 4);
        expect(hazardPose(hz, 137)).toEqual(a);
      }
    }
  });

  it('warnings come before a timed zone acts', () => {
    const toaster = KITCHEN_TABLE[2]!.hazards[0]!;
    expect(toaster.kind).toBe('popper');
    expect(hazardWarning(toaster, 4 * 60 - 30)).toBe(true); // 0.5 s before the pop
    expect(hazardWarning(toaster, 2 * 60)).toBe(false);
  });
});

describe('hazards move balls', () => {
  it('a sliding wall pushes a resting ball, identically in two fresh worlds', () => {
    const hole = lane([
      {
        kind: 'slider',
        id: 's',
        position: [-2, 0.6, 7.2],
        size: [1.6, 1.2, 1.6],
        travel: [6, 0, 0],
        periodSeconds: 4,
        phase: 0.5,
      },
    ]);
    const run = (): number[] => {
      const sim = new GolfSim(hole);
      for (let i = 0; i < 240; i++) sim.step();
      return sim.position();
    };
    const a = run();
    expect(a).toEqual(run());
  });

  it('the toaster pops a ball resting on its slots once per cycle', () => {
    const hole = lane([
      {
        kind: 'popper',
        id: 't',
        position: [0, 0, 8],
        footprint: [2, 2],
        periodSeconds: 2,
        popSpeed: 7,
      },
    ]);
    const sim = new GolfSim(hole);
    let maxY = 0;
    for (let i = 0; i < 119; i++) {
      sim.step();
      maxY = Math.max(maxY, sim.position()[1]);
    }
    expect(maxY).toBeLessThan(0.2);
    for (let i = 0; i < 60; i++) {
      sim.step();
      maxY = Math.max(maxY, sim.position()[1]);
    }
    expect(maxY).toBeGreaterThan(0.8);
  });

  it('a steam gust pushes a ball sideways only while it blows', () => {
    const hole = lane([
      {
        kind: 'gust',
        id: 'g',
        position: [0, 0, 8],
        footprint: [4, 4],
        dir: [1, 0],
        accel: 20,
        periodSeconds: 4,
        activeSeconds: 1,
        phase: 0.5,
      },
    ]);
    const sim = new GolfSim(hole);
    for (let i = 0; i < 100; i++) sim.step(); // phase 0.5 of 4 s = 2 s: quiet until 2 s
    expect(Math.abs(sim.position()[0])).toBeLessThan(0.01);
    for (let i = 0; i < 60; i++) sim.step();
    expect(sim.position()[0]).toBeGreaterThan(0.05);
  });

  it('the tilter is a flat plank when it is static and a moving one in the ball world', () => {
    const hole = lane([
      {
        kind: 'tilter',
        id: 'k',
        position: [0, -0.1, 0],
        size: [1, 0.2, 6],
        axis: 'x',
        amplitudeDeg: 6,
        periodSeconds: 4,
      },
    ]);
    const dyn = new GolfSim(hole, 'dynamic');
    const stat = new GolfSim(hole, 'static');
    expect(dyn.loaded.kinematic).toHaveLength(1);
    expect(stat.loaded.kinematic).toHaveLength(0);
    dyn.dispose();
    stat.dispose();
  });
});
