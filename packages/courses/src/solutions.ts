import solutions from '../solutions/solutions.json' with { type: 'json' };

/** One stroke of a proof-of-holeability: wait `wait` ticks, then hit at `yaw` (radians) with `power` (0..1). */
export interface SolutionStroke {
  wait: number;
  yaw: number;
  power: number;
}

/**
 * For every hole id, a sequence of strokes found by `tools/solve-holes.mjs` that holes the ball.
 * CI replays them (`packages/shared/src/holes.solve.test.ts`) and checks the stroke count is at
 * most par + 2. Regenerate after changing a hole: `pnpm solve-holes`.
 */
export const SOLUTIONS = solutions as unknown as Record<string, SolutionStroke[]>;
