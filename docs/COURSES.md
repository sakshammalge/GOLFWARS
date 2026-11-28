# Courses and holes (M5)

A **course** is an ordered list of holes. `packages/courses/src/holes.ts` registers two: `kitchen` ("Kitchen Table", 6 holes, the default) and `practice` (the three old test holes). The host picks one in the lobby (`course` message, lobby only); the choice is in the room state (`GolfState.course`) and every client builds the holes from its own copy of `COURSES`. The offline tutorial hole (`TUTORIAL_HOLE`) is separate and is not in any course.

A hole is a JSON file in `packages/courses/holes/`, validated by the zod schema in `src/schema.ts` and by `validateHoleGeometry` (`src/geometry.ts`). Units are metres, y is up. Everything is built from boxes; there are no art files.

## Pieces

| `type` | What it is |
| --- | --- |
| `floor` | A flat box. `position` is the CENTRE of the box, so a floor whose top is at y=0 is at y=-size.y/2. `surface` (felt, wood, sugar) sets friction and bounce. |
| `ramp` | A box tilted by `slope` (degrees, 0 to 45) about its local x axis; the +z end is uphill and `rotation` is the yaw in degrees. |
| `wall` | A static box that balls bounce off (and Windups cannot cross). |
| `bumper` | A round post with extra bounce. |
| `cup` | A floor with a hole in it plus a sensor: the ball counts as holed when it is inside. Exactly one per hole. |
| `windingPost` | A brass post. A Windup standing within 1.6 m of one rewinds its key fast. |
| `crate` | A gadget crate (no collider). It must rest on a floor and be reachable on foot from the tee. 1 to 3 per hole, 8 at most. |

Optional fields on any piece: `bank` (degrees of roll about the piece's local z axis, used for the banked Fruit Bowl ring), `color` (0xRRGGBB, for the mesh only) and `look` (a name that picks a themed mesh, for example `teapot`). Colour and look never change the physics.

Hole fields: `id`, `name`, `par`, `tee`, `startYaw`, `cup`, `pieces`, `hazards` (0 to 4), `route` (waypoints `[x, z]`, tee to cup, used by CI to check a Windup can walk it) and `theme` (picks the scenery set: placemat, cutlery, cereal, sugar, fruit, teapot).

## Hazards (the one live thing on a hole)

Every hazard is a PURE FUNCTION of the sim tick. `packages/courses/src/hazards.ts` has `hazardPose(hazard, tick)`, `zoneActive`, `cycleTick`, `secondsUntilActive` and `hazardWarning`. Nothing is networked: the server and every client compute the same pose from the same tick, and the client draws at the interpolated render tick (about 100 ms behind). Hazards therefore cost no bandwidth.

| `kind` | Behaviour | Main fields |
| --- | --- | --- |
| `tilter` | A plank that rocks about an axis like a seesaw (sine). | `position`, `size`, `axis`, `amplitudeDeg`, `periodSeconds` |
| `slider` | A box that slides back and forth along `travel` (sine). | `position`, `size`, `travel`, `periodSeconds` |
| `roller` | A ball that rolls round a `circle` or along a `line`. | `radius`, `path`, `periodSeconds`, `reverse` |
| `popper` | A zone that flicks balls upward once per period (the toaster). | `position`, `footprint`, `popSpeed`, `periodSeconds`, `warnSeconds` |
| `gust` | A zone that pushes balls along `dir` while it is active (the steam vent). | `position`, `footprint`, `dir`, `accel`, `periodSeconds`, `activeSeconds`, `warnSeconds` |

All hazards also take `id`, `phase` (0..1 offset in the cycle), `color` and `look`. `popper` and `gust` have `warnSeconds`: the HUD shows a toast and a warning sound before they fire.

### How moving hazards behave for Windups

Windups walk in private, course-only worlds (see [NETCODE.md](NETCODE.md)); the ball lives in the shared ball world. So:

- **Balls** are pushed, lifted, blocked and bounced by hazards. `tilter`, `slider` and `roller` are kinematic position-based bodies in the ball world only; `popper` and `gust` act through `applyZoneHazards`, run before every world step.
- **Windups ignore moving hazards.** Sliders and rollers do not exist in a Windup's world, so you can walk straight through them and nobody can be crushed or knocked off a hole by a timer. A `tilter` is a FLAT plank (at the yaw the piece has) in Windup worlds, so you can still walk across it to reach a ball resting on it. Zone hazards never touch Windups.
- Because the rule is "Windups see static geometry only", client prediction stays bit-identical to the server without sending hazard state.
- Any NEW moving hazard must either be a pure function of the server tick (like these) or be ball-only. Anything else would break prediction.

## Authoring a hole

1. Easiest is the generator: edit the layout code in `tools/gen-kitchen-table.mjs` (floors as rectangles, walls traced around them automatically, ramps, `crate`, `post`, `bumper`, hazards) and run `node tools/gen-kitchen-table.mjs`. It rewrites `holes/kt*.json`. You can also write the JSON by hand (see `holes/tutorial.json`).
2. Add the hole to a course in `src/holes.ts`.
3. Put crates on risky side paths (a nook off the main line), a Winding Post where the walk is long, and at most ONE hazard.
4. Write a `route`: a few waypoints a Windup can walk from tee to cup (you cannot run straight through the walls; use the same doorways the ball uses).
5. Run `pnpm validate-courses` (schema, tee and cup on floors, a ball rests on the tee).
6. Solve it: `pnpm solve-holes <hole id>` (see below). Set `par` to what the solver found plus 1 (par = best known + 1 for an average player).

## Tests that prove a hole is playable

- `packages/courses/src/courses.test.ts`: schema, geometry, crates reachable, six Kitchen Table holes with pars, hazards and routes.
- `packages/shared/src/holes.solve.test.ts` runs in CI and has two parts per hole:
  - **Holeable within par + 2.** `packages/courses/solutions/solutions.json` holds a recorded solution per hole: a list of strokes `{wait, yaw, power}` where `wait` is the number of ticks to idle before the stroke (this is what makes timed hazards reproducible). `replaySolution` (`packages/shared/src/solve.ts`) runs them in the real deterministic ball sim and the test requires that the ball is holed within `par + 2` strokes and never goes out of bounds.
  - **A Windup can walk tee to cup.** A Windup follows the `route` in its private world; it must not fall, must finish near the cup and must take less than 60 s.
- `packages/shared/src/hazards.test.ts`: hazard poses and warnings, determinism, popper and gust effects, tilter dynamic against static.

### The solver

`tools/solve-holes.mjs` (`pnpm solve-holes kt-3 kt-4`, one hole takes minutes, so run several in parallel) is a beam search over yaw, power and wait ticks guided by a path-distance field to the cup. When it thinks the ball is holed it replays the strokes with `replaySolution` and, if the replay differs, nudges the last stroke (`verifyOrRepair`). Results are merged into `solutions.json`. RE-RUN IT whenever you change a hole's pieces, hazards or the ball physics numbers; the CI test fails if a stored solution no longer holes out.

## The six Kitchen Table holes

| # | Hole | Par | Theme | Hazard |
| --- | --- | --- | --- | --- |
| 1 | Placemat Opener | 3 | placemat, mugs | none |
| 2 | Cutlery Crossing | 3 | cutlery | `tilter` butter-knife seesaw, +-4 degrees, 5 s |
| 3 | Cereal Box Canyon | 5 | cereal boxes | `popper` toaster every 4 s (pop speed 7 m/s) |
| 4 | Sugar Cube Maze | 5 | sugar cubes | `slider` sugar-cube wall, 7 m travel, 6 s |
| 5 | Fruit Bowl Loop | 4 | fruit | `roller` orange round a banked ring, 15 s |
| 6 | Teapot Finale | 4 | teapot | `gust` steam vent, 6 s period, 1.5 s active, pushes +x |

All numbers live in the JSON files (hazard numbers are per hole), not in code.
