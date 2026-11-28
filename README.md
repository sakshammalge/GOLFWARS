# GolfWars

A free, browser-based party golf game for 2 to 8 players: wind-up toys racing to sink their balls across a giant house, bonking each other along the way. Low-poly 3D, played from a link. Hobby project, never monetised.

## Quick start

Requires Node 20+ and pnpm (`corepack enable`).

```sh
pnpm install
pnpm dev
```

This starts the Colyseus server on `ws://localhost:2567` and the client on http://localhost:5173. The title screen offers **Create room** and **Join room** (online with friends), **How to play** (a 2-minute offline tutorial hole) and **Solo practice** (three short holes, no server needed), plus **Settings**.

### Play online (free, one link)

The game server also serves the website, so one free Render service is all you need: sign up at render.com with GitHub, **New > Blueprint**, pick this repo, **Apply**, then open the URL Render shows (for example https://golfwars-server.onrender.com), press **Create room** and share the link. The free tier sleeps after about 15 minutes idle (first visit then takes about a minute). Full guide: [docs/DEPLOY.md](docs/DEPLOY.md).

### Playing with friends (M3 online multiplayer)

1. Run `pnpm dev`, open http://localhost:5173 and press **Create room**. You get a 5-letter room code and a share link such as `http://localhost:5173/?room=KQZMT`.
2. Friends open that link (or enter the code under **Join room**). In the lobby everyone picks a nickname, one of four Windups (Sprocket the tin robot, Marmalade the wooden duck, Captain Fizz the bottle-cap soldier, Pip the clockwork mouse; duplicates are fine) and a unique colour (it tints an accent part), and presses **I'm ready**. The host (first player) picks the **course** (Kitchen Table, 6 holes, or Practice, 3 short holes) and presses **Start match**: 2 to 8 players play the holes at the same time, each with their own ball. Each hole starts with a 3 s intro and ends when everyone has holed out, or after 90 s (unfinished players score par + 3), followed by 5 s of results. After the last hole you get a podium and table; the host then restarts with the same players or sends everyone back to the lobby. Matches cannot be joined once started.

**Scoring:** strokes plus a finish bonus (1st to hole out -2, 2nd -1, others 0); ties share the place. Lowest total wins. **Crates** sit on side paths (1 to 3 per hole): run into one to get a random gadget (one slot) and press Q to use it. See [docs/GADGETS.md](docs/GADGETS.md).
3. **Same Wi-Fi / LAN:** the client dev server listens on all interfaces and the client talks to `ws://<the page's host>:2567`, so friends just open `http://<your-LAN-IP>:5173/?room=KQZMT` (find your IP with `ip addr` / `ipconfig`; allow ports 5173 and 2567 in your firewall). If the server runs elsewhere, set `VITE_SERVER_URL=ws://host:2567` (see `apps/client/.env.example`) before `pnpm dev` / `pnpm build`.
4. Refreshing the tab or a network blip is fine: the game rejoins your seat (same colour, ball and score) for up to 60 s; after that you are scored par + 3 for unfinished holes.
5. Press **F3** for the netcode panel: RTT, snapshot rate, prediction error, and sliders to simulate lag (RTT, jitter, packet loss). `?lag=150&jitter=20&loss=2` in the URL starts with it on.

How it works: [docs/NETCODE.md](docs/NETCODE.md).

### Controls

You are a wind-up toy (a "Windup"). Run to your ball and hit it.

| Input | Action |
| --- | --- |
| W A S D | Run, relative to the camera |
| Shift | Sprint (drains the wind-up key) |
| Space | Jump (costs a chunk of key) |
| Hold left mouse, release | Charge power (0-100%, ping-pongs) and hit the ball. Only works within 1 m of your resting ball; the Windup turns to face the aim. Esc cancels the charge |
| Right click (no drag) or F | Club "bonk": topples other Windups (not balls) |
| Q | Use your gadget (picked up from a crate) |
| Middle/right mouse drag, or Z / C | Orbit the camera (the shot goes where the camera looks) |
| Mouse wheel | Zoom |
| Left / Right arrows (A / D while charging) | Fine aim |
| Esc | Pause menu (resume, settings, leave). While charging a shot, Esc only cancels the charge. In an online match the game keeps running behind the menu |
| F3 | Debug overlay: FPS, Rapier collider wireframe, Windup and key state |

The wind-up key (top left) is your stamina: sprinting and jumping drain it, standing still rewinds it slowly, and standing next to a brass **Winding Post** (holes 2 and 3) rewinds it fast. At zero you freeze until it is rewound to 25%. A bonk topples a Windup for 1.5 s, removes 40% of its key and gives it 2 s of bonk immunity after it gets up; the swinger waits 0.8 s before the next swing. Hole 1 has two practice dummies to bonk. Falling off the table puts you back next to your ball with no penalty.

The dotted arc previews the shot.

### The Kitchen Table course

Wind-up toys play golf at night in the Big House: six holes across an oversized kitchen table. Every hole after the first has ONE live hazard on a timer that is the same for everybody (it is driven by the server tick). Hazards move **balls** and never your Windup: you can walk through them. Details in [docs/COURSES.md](docs/COURSES.md).

| # | Hole | Par | Live hazard |
| --- | --- | --- | --- |
| 1 | Placemat Opener | 3 | none (learn the controls) |
| 2 | Cutlery Crossing | 3 | A butter-knife seesaw tilts on the middle bridge |
| 3 | Cereal Box Canyon | 5 | A toaster pops balls up every 4 s (the HUD warns you first) |
| 4 | Sugar Cube Maze | 5 | A sugar-cube wall slides across the maze |
| 5 | Fruit Bowl Loop | 4 | An orange rolls round the banked ring |
| 6 | Teapot Finale | 4 | A steam vent blows balls sideways for 1.5 s every 6 s |

### Menus, settings, audio

- **Settings** (title screen or pause menu): master, music and effects volume, mute, mouse sensitivity, invert camera orbit, show FPS, reduced camera shake. Saved in your browser. Everything in the menus works with mouse or keyboard (Tab, Enter, Space, Esc).
- **Sound** is synthesised in the browser (no audio files): swing, hit (louder when you hit harder), roll, cup, bounce, bonk, gadgets, jingles, a music-box menu theme and a toy-piano in-hole theme that speeds up for the last 20 s of the hole timer. Other players' sounds are quieter and panned by distance. Audio starts after your first click.
- **How to play** is an offline tutorial hole (about 90 seconds): walk to the ball, charge and hit, sprint and watch the key, rewind at a Winding Post, bonk a dummy, grab a crate, use the gadget, sink the ball.

Other scripts: `pnpm --filter @golfwars/server bench 8 15` (8 bot players, server CPU and bandwidth), `pnpm build`, `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm format`, `pnpm validate-courses`. `pnpm e2e:m1` and `pnpm e2e:m2` are local Playwright checks (need Chrome and the Vite dev server, because the `?cheats` test hook only exists in dev builds; see `tools/e2e-m2.mjs`). `pnpm e2e:m3` starts its own server and Vite and drives two Chrome pages through the lobby and a match at 150 ms simulated lag. `pnpm e2e:m4` does the same for the match rules and all four gadgets and writes `docs/screenshots/m4-*.png`. `pnpm e2e:m5` plays the six Kitchen Table holes with two players to the podium, then the tutorial, and writes `docs/screenshots/m5-*.png`. `pnpm solve-holes [ids]` re-runs the hole solver that proves every hole can be completed (see docs/COURSES.md).

**Tuning (dev only):** every gameplay number lives in `BALANCE` (`packages/shared/src/balance.ts`). Copy `apps/server/balance.dev.example.json` to `apps/server/balance.dev.json` (gitignored) while `pnpm dev` runs; edits apply live and are broadcast to clients. Production ignores the file.

## Layout

```
apps/client/       Vite + Three.js browser client
apps/server/       Colyseus game server (Node, TypeScript): the `golf` room, lobby schema, match loop
packages/shared/   Shared constants, message types, ball physics, the Windup character (Rapier), key/bonk logic, golf rules, `MatchSim` and the netcode (snapshots, prediction, interpolation, lag sim)
packages/courses/  Course schema (zod), Rapier collider loader and hole JSON files
tools/             Dev tooling
docs/              Docs: DEPLOY.md, tasks/
```

## More

- [CONTRIBUTING.md](CONTRIBUTING.md): branches, PRs, commits, task briefs
- [docs/NETCODE.md](docs/NETCODE.md): tick rates, messages, prediction, lag compensation, bandwidth
- [docs/COURSES.md](docs/COURSES.md): authoring holes, pieces, hazards, the solver and tests
- [docs/GADGETS.md](docs/GADGETS.md): gadgets, crates and tuning
- [docs/DEPLOY.md](docs/DEPLOY.md): one-click Render deploy (Cloudflare Pages is optional)
