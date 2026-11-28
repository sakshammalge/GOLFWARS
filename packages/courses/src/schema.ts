import { z } from 'zod';

export const SURFACES = ['felt', 'wood', 'sugar'] as const;
/** felt = normal, wood = fast, sugar = slow and sandy. */
export type Surface = (typeof SURFACES)[number];

export const PIECE_TYPES = [
  'floor',
  'wall',
  'ramp',
  'cup',
  'bumper',
  'windingPost',
  'crate',
] as const;
export type PieceType = (typeof PIECE_TYPES)[number];

export type Vec3 = [number, number, number];

const finite = z.number().refine(Number.isFinite, 'must be finite');
const vec3 = z.tuple([finite, finite, finite]);
const size3 = z.tuple([
  finite.refine((n) => n > 0, 'must be > 0'),
  finite.refine((n) => n > 0, 'must be > 0'),
  finite.refine((n) => n > 0, 'must be > 0'),
]);

export const pieceSchema = z.object({
  type: z.enum(PIECE_TYPES),
  /** Centre of the piece's bounding box (hole centre for `cup`). Units are metres, y is up. */
  position: vec3,
  /** Yaw in degrees around the vertical axis. */
  rotation: finite.default(0),
  /**
   * Full extents [x, y, z] before rotation. Boxes: width, thickness, length. Ramps: width,
   * thickness, slope length (along local +z, which is the uphill end). Bumpers and winding
   * posts: [diameter, height, diameter] (x is the diameter). Crates are gadget crates: a pickup
   * with no collider, `position` is the centre of the box (rest it on a floor). Defaults per type:
   * see `DEFAULT_SIZES`.
   */
  size: size3.optional(),
  /** Defaults to felt for floor/ramp/cup and wood for wall/bumper. */
  surface: z.enum(SURFACES).optional(),
  /** Ramps only: incline in degrees (default 12). */
  slope: finite.refine((n) => n > 0 && n < 45, 'slope must be in (0, 45) degrees').optional(),
  /**
   * Banked curve support: roll in degrees around the piece's local z axis (its length), after yaw
   * and slope. Positive lifts the local +x side (a negative bank lifts -x). Floors, walls and ramps.
   */
  bank: finite.refine((n) => Math.abs(n) < 45, 'bank must be within +-45 degrees').optional(),
  /** Visual only: 0xRRGGBB tint for the mesh (the physics ignores it). */
  color: z.number().int().min(0).max(0xffffff).optional(),
  /** Visual only: name of a decoration style the client knows (spoon, fork, box, ...). */
  look: z.string().max(24).optional(),
});
export type PieceInput = z.input<typeof pieceSchema>;
export type Piece = z.output<typeof pieceSchema>;

const period = finite.refine((n) => n >= 0.5 && n <= 60, 'periodSeconds must be 0.5..60');
const hazardBase = {
  id: z.string().min(1).max(24),
  /** Phase offset as a fraction of a period (0..1). */
  phase: finite.default(0),
  color: z.number().int().min(0).max(0xffffff).optional(),
  look: z.string().max(24).optional(),
};

/**
 * Live hazards: moving or timed things driven ONLY by the server tick (`hazards.ts`), so the server
 * and every client agree without sending anything. Kinematic ones (tilter, slider, roller) exist
 * in the ball's world only; Windups walk through them (a tilter is a flat, static plank for
 * Windups, so a ball resting on it can still be reached). Zone ones (popper, gust) only act on balls.
 */
export const hazardSchema = z.discriminatedUnion('kind', [
  /** A plank that tilts like a seesaw: angle = amplitudeDeg * sin(2 pi t / period) about `axis`. */
  z.object({
    ...hazardBase,
    kind: z.literal('tilter'),
    position: vec3,
    rotation: finite.default(0),
    size: size3,
    axis: z.enum(['x', 'z']).default('x'),
    amplitudeDeg: finite.refine((n) => n > 0 && n <= 30, 'amplitude must be in (0, 30]'),
    periodSeconds: period,
    surface: z.enum(SURFACES).default('wood'),
  }),
  /** A box that slides back and forth: offset = travel / 2 * sin(2 pi t / period). */
  z.object({
    ...hazardBase,
    kind: z.literal('slider'),
    position: vec3,
    rotation: finite.default(0),
    size: size3,
    travel: vec3,
    periodSeconds: period,
    surface: z.enum(SURFACES).default('wood'),
  }),
  /** A ball that rolls along a path and knocks balls out of the way. */
  z.object({
    ...hazardBase,
    kind: z.literal('roller'),
    radius: finite.refine((n) => n > 0.1 && n < 2, 'radius must be in (0.1, 2)'),
    path: z.discriminatedUnion('type', [
      z.object({ type: z.literal('circle'), center: vec3, radius: finite }),
      z.object({ type: z.literal('line'), a: vec3, b: vec3 }),
    ]),
    periodSeconds: period,
    /** Roll the other way round the circle / start from the other end. */
    reverse: z.boolean().default(false),
  }),
  /** Toaster: every period, balls inside the footprint are popped upward. */
  z.object({
    ...hazardBase,
    kind: z.literal('popper'),
    position: vec3,
    rotation: finite.default(0),
    /** Footprint [width, depth] of the slots (the toaster body is drawn around it). */
    footprint: z.tuple([finite, finite]),
    periodSeconds: period,
    popSpeed: finite.default(7),
    /** Warning shown this long before each pop (s). */
    warnSeconds: finite.default(1),
  }),
  /** Steam vent: for `activeSeconds` of every period, balls in the zone are pushed along `dir`. */
  z.object({
    ...hazardBase,
    kind: z.literal('gust'),
    position: vec3,
    rotation: finite.default(0),
    footprint: z.tuple([finite, finite]),
    /** Horizontal push direction (x, z), need not be normalised. */
    dir: z.tuple([finite, finite]),
    /** Ball acceleration while active (m/s^2). */
    accel: finite.default(14),
    periodSeconds: period,
    activeSeconds: finite.default(1.5),
    warnSeconds: finite.default(1),
  }),
]);
export type Hazard = z.output<typeof hazardSchema>;
export type HazardInput = z.input<typeof hazardSchema>;

export const holeSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    par: z.number().int().min(1).max(12),
    /** Where the ball is placed: a point on the surface of a floor/cup piece. */
    tee: vec3,
    /** Initial camera/aim direction in degrees (0 = looking down -z). Defaults to tee -> cup. */
    startYaw: finite.optional(),
    pieces: z.array(pieceSchema).min(1),
    cup: z.object({ position: vec3 }),
    /** Live hazards (see `hazardSchema`). */
    hazards: z.array(hazardSchema).max(4).default([]),
    /**
     * Author-supplied walking route [x, z] from the tee to the cup (the Windup follows it in the CI
     * walkability test). Pieces of floor along it must be continuous.
     */
    route: z.array(z.tuple([finite, finite])).optional(),
    /** Visual theme hint for the client (sky/props): free text, e.g. "placemat". */
    theme: z.string().max(24).optional(),
  })
  .superRefine((hole, ctx) => {
    const cups = hole.pieces.filter((p) => p.type === 'cup');
    if (cups.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['pieces'],
        message: `a hole needs exactly one cup piece (found ${cups.length})`,
      });
    }
    const crates = hole.pieces.filter((p) => p.type === 'crate').length;
    if (crates > MAX_CRATES_PER_HOLE) {
      ctx.addIssue({
        code: 'custom',
        path: ['pieces'],
        message: `a hole can have at most ${MAX_CRATES_PER_HOLE} crates (found ${crates})`,
      });
    }
    hole.pieces.forEach((p, i) => {
      if (p.type !== 'cup') return;
      const [w, h, d] = resolveSize(p);
      if (w <= CUP_HOLE_SIZE || d <= CUP_HOLE_SIZE || h <= CUP_PIT_DEPTH) {
        ctx.addIssue({
          code: 'custom',
          path: ['pieces', i, 'size'],
          message: `cup piece must be wider than ${CUP_HOLE_SIZE} and thicker than ${CUP_PIT_DEPTH}`,
        });
      }
    });
  });
export type HoleInput = z.input<typeof holeSchema>;
export type Hole = z.output<typeof holeSchema>;

/** Side of the square hole cut into a `cup` piece, and how deep the pit is. */
export const CUP_HOLE_SIZE = 0.6;
export const CUP_PIT_DEPTH = 0.3;

/** The snapshot carries the available crates as one byte, so a hole has at most 8. */
export const MAX_CRATES_PER_HOLE = 8;

export const DEFAULT_SIZES: Record<PieceType, Vec3> = {
  floor: [4, 0.4, 4],
  wall: [4, 0.5, 0.3],
  ramp: [2, 0.3, 3],
  cup: [2, 0.4, 2],
  bumper: [0.8, 0.6, 0.8],
  windingPost: [0.4, 1.2, 0.4],
  crate: [0.6, 0.6, 0.6],
};

export const DEFAULT_SLOPE_DEG = 12;

export function resolveSize(p: Pick<Piece, 'type' | 'size'>): Vec3 {
  return p.size ?? DEFAULT_SIZES[p.type];
}

export function resolveSurface(p: Pick<Piece, 'type' | 'surface'>): Surface {
  if (p.surface) return p.surface;
  return p.type === 'wall' || p.type === 'bumper' || p.type === 'windingPost' ? 'wood' : 'felt';
}

/** Parses and validates untrusted JSON into a Hole; throws a ZodError with readable paths. */
export function parseHole(raw: unknown): Hole {
  return holeSchema.parse(raw);
}
