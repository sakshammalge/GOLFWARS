# tools

Dev scripts.

- `validate-courses.mjs`: loads every `packages/courses/holes/*.json`, checks the schema and that the tee and cup sit on a floor and a ball rests on the tee in the physics sim. Run with `pnpm validate-courses` (also runs in CI).
- `e2e-m1.mjs`, `e2e-m2.mjs`: local Playwright checks (system Chrome, software GL) that play the game and save screenshots to `docs/screenshots/`. They need the Vite dev server (`pnpm --filter @golfwars/client dev`) because the `?cheats` test hook is dev-only. Not run in CI.
- `e2e-m3.mjs`: local two-browser Playwright smoke test of online multiplayer at 150 ms simulated lag (`pnpm e2e:m3`). It starts its own server (port 2599, `GOLFWARS_CHEATS=1` hole-out hook) and Vite dev server (port 5199), so nothing else needs to be running. Saves `docs/screenshots/m3-*.png`. Not run in CI.
- `e2e-m4.mjs`: local two-browser Playwright test of the M4 rules and gadgets (`pnpm e2e:m4`). Own server (port 2598, `GOLFWARS_CHEATS=1`, a temporary balance file that also exercises the hot reload) and Vite (port 5198). Plays a full 3-hole match: A walks into a crate, uses gadgets that visibly affect B, both hole out on every hole, podium, rematch vote and restart. Saves `docs/screenshots/m4-*.png`. Not run in CI.
- `e2e-m5.mjs`: local Playwright test of M5 (`pnpm e2e:m5`). Own server (port 2597, `GOLFWARS_CHEATS=1`) and Vite (port 5197). Two players pick different Windups in the lobby, play all six Kitchen Table holes to the podium (a wide screenshot of each hole with its live hazard), then a third page completes the offline tutorial. Saves `docs/screenshots/m5-*.png`. Not run in CI.
- `gen-kitchen-table.mjs`: generates `packages/courses/holes/kt*.json` from compact layout code (see `docs/COURSES.md`).
- `solve-holes.mjs`: beam-search solver that records a verified solution per hole in `packages/courses/solutions/solutions.json`, which CI replays (`pnpm solve-holes kt-3`). Slow (minutes per hole).
- `e2e-prod.mjs`: local check of a production build (`node tools/e2e-prod.mjs [url]`, default http://localhost:10000). Needs the built client and the server started with `NODE_ENV=production PORT=10000`; checks `/health`, a hashed asset's cache header, and that two Chrome pages create and join a room over the same origin. Not run in CI.
