import {
  BoxGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  RingGeometry,
} from 'three';
import { type Hole } from '@golfwars/courses';
import {
  GadgetEffects,
  GadgetInventory,
  GADGET_INFO,
  GolfSim,
  NO_INPUT,
  PHYSICS,
  STEP_DT,
  Windup,
  inBallReach,
  resolveBonks,
  type WindupInput,
  advance,
  beginPlay,
  createRound,
  currentHole,
  holeEndText,
  holeIntroText,
  initPhysics,
  previewShot,
  recordHoled,
  recordPenalty,
  recordStroke,
  restartRound,
  scorecard,
  type RoundState,
  type Vec3,
} from '@golfwars/shared';
import { AimPreview } from './aimPreview.js';
import { audio } from './audio/audio.js';
import { GadgetFx } from './gadgetFx.js';
import { animateCrate } from './gadgetMeshes.js';
import { settings } from './settings.js';
import { TUTORIAL_STEPS, TutorialProgress } from './tutorial.js';
import type { PauseMenu } from './ui/pauseMenu.js';
import type { SettingsPanel } from './ui/settingsPanel.js';
import { h } from './ui/dom.js';
import { buildHoleMeshes, buildScenery, type HoleGroup } from './courseMeshes.js';
import { Hud } from './hud.js';
import type { Stage } from './scene.js';
import { ShotControls } from './shotControls.js';
import { WindupModel } from './windupModel.js';

const TABLE_COLOR = 0x7b5a3c;
const PLAYER_COLOR = 0x3d7bff;
const DUMMY_COLORS = [0xf2a33a, 0xa65fd6];
/** Practice dummies standing on hole 1 of the practice course (feet positions), see T2.3. */
const DUMMY_SPOTS: [number, number, number][] = [
  [-0.6, 0, 2.6],
  [0.7, 0, 0.9],
];
/** The tutorial's dummy and where the Windup starts (a few metres from the ball). */
const TUTORIAL_DUMMY: [number, number, number] = [-1.4, 0, -2.2];
const TUTORIAL_START: [number, number, number] = [2, 0, 10.2 - 0.9];
const RING_COLOR_READY = 0x7ddc6b;
const RING_COLOR_FAR = 0xffffff;
/** The camera looks at this height above the Windup's feet. */
const CAMERA_HEIGHT = 0.6;
const INTRO_SECONDS = 2.4;
const HOLE_END_SECONDS = 3;

export interface GameOptions {
  holes: Hole[];
  courseName: string;
  /** The "How to play" hole: on-screen prompts, a dummy, a crate and a gadget. */
  tutorial?: boolean;
  pause: PauseMenu;
  settingsPanel: SettingsPanel;
  /** Back to the title screen. */
  onExit(): void;
}

/** A Windup plus its mesh, with the last two physics positions for smooth rendering. */
class Actor {
  readonly model: WindupModel;
  prev: Vec3;
  cur: Vec3;

  constructor(
    readonly windup: Windup,
    color: number,
    scene: Group,
    model = 0,
  ) {
    this.model = new WindupModel(color, model);
    scene.add(this.model.group);
    this.prev = this.cur = windup.position();
  }

  /** Call before stepping the Windup. */
  begin(): void {
    this.prev = this.cur;
  }

  /** Call after stepping the Windup. */
  end(): void {
    this.cur = this.windup.position();
  }

  /** Teleported (respawn): do not interpolate across the jump. */
  snap(): void {
    this.prev = this.cur = this.windup.position();
  }

  render(alpha: number, dt: number, sprinting: boolean): Vec3 {
    const x = this.prev[0] + (this.cur[0] - this.prev[0]) * alpha;
    const y = this.prev[1] + (this.cur[1] - this.prev[1]) * alpha;
    const z = this.prev[2] + (this.cur[2] - this.prev[2]) * alpha;
    this.model.group.position.set(x, y, z);
    const w = this.windup;
    this.model.update(dt, {
      status: w.status,
      speed: w.horizontalSpeed,
      yaw: w.yaw,
      key: w.key.key,
      toppleProgress: w.toppleProgress,
      swingProgress: w.swingProgress,
      immune: w.immune,
      sprinting,
    });
    return [x, y, z];
  }

  dispose(scene: Group): void {
    scene.remove(this.model.group);
    this.model.dispose();
    this.windup.dispose();
  }
}

/** Orchestrates one offline round: physics sim, the Windup and dummies, meshes, input, HUD. */
export class Game {
  private readonly hud = new Hud();
  private readonly aim = new AimPreview();
  private readonly controls: ShotControls;
  private readonly ballMesh = new Mesh(
    new IcosahedronGeometry(PHYSICS.ball.radius, 1),
    new MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.6 }),
  );
  private readonly table = new Mesh(
    new BoxGeometry(120, 1, 120),
    new MeshStandardMaterial({ color: TABLE_COLOR, flatShading: true, roughness: 1 }),
  );
  private readonly actorsGroup = new Group();
  private readonly ring = new Mesh(
    new RingGeometry(0.3, 0.38, 32),
    new MeshBasicMaterial({
      color: RING_COLOR_FAR,
      transparent: true,
      opacity: 0.7,
      side: DoubleSide,
    }),
  );
  private player!: Actor;
  private dummies: Actor[] = [];
  private nextId = 1;
  private swingQueued = false;
  private sprintingNow = false;
  private courseGroup: HoleGroup | null = null;
  private sim!: GolfSim;
  private scratch!: GolfSim;
  private hole!: Hole;
  private round: RoundState;
  private readonly holes: Hole[];
  private readonly tutorial: TutorialProgress | null;
  private readonly fx = new GadgetFx();
  private inventory!: GadgetInventory;
  private effects!: GadgetEffects;
  private usedGadget = false;
  private gadgetQueued = false;
  private paused = false;
  private tutorialBox: HTMLElement | null = null;
  private crates: import('three').Group[] = [];
  private scenery: Group | null = null;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private lastKey = 1;
  private ratchetT = 0;
  private lastBallVel: Vec3 = [0, 0, 0];
  /** Seconds until the current banner phase ends (intro / hole-end). */
  private phaseTimer = 0;
  private acc = 0;
  private prevPos: Vec3 = [0, 0, 0];
  private curPos: Vec3 = [0, 0, 0];

  constructor(
    private readonly stage: Stage,
    private readonly opts: GameOptions,
  ) {
    this.holes = opts.holes;
    this.round = createRound(opts.holes);
    this.tutorial = opts.tutorial ? new TutorialProgress() : null;
    this.ballMesh.castShadow = true;
    this.table.receiveShadow = true;
    this.ring.rotation.x = -Math.PI / 2;
    this.stage.scene.add(
      this.ballMesh,
      this.aim.object,
      this.table,
      this.actorsGroup,
      this.ring,
      this.fx.group,
    );
    this.stage.rig.onRightClick = () => (this.swingQueued = true);
    window.addEventListener('keydown', (e) => {
      if (this.paused) return;
      if (e.code === 'KeyF' && !e.repeat) this.swingQueued = true;
      if (e.code === 'KeyQ' && !e.repeat && !(e.target instanceof HTMLInputElement))
        this.gadgetQueued = true;
    });
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape' || e.repeat || this.opts.settingsPanel.visible) return;
      if (this.controls.charging) return; // Esc first cancels a charge, it does not open the menu
      if (this.paused) this.resume();
      else this.pauseGame();
    });
    this.controls = new ShotControls(stage.renderer.domElement, stage.keys, {
      onShoot: (power, aimOffset) => this.shoot(power, aimOffset),
    });
  }

  private pauseGame(): void {
    this.paused = true;
    this.controls.setEnabled(false);
    this.opts.pause.show({
      resume: () => this.resume(),
      settings: () => this.opts.settingsPanel.show(() => this.opts.pause.show(this.pauseActions())),
      leave: () => this.opts.onExit(),
      note: 'Solo play is paused.',
    });
  }

  private pauseActions() {
    return {
      resume: () => this.resume(),
      settings: () => this.opts.settingsPanel.show(() => this.opts.pause.show(this.pauseActions())),
      leave: () => this.opts.onExit(),
      note: 'Solo play is paused.',
    };
  }

  private resume(): void {
    this.paused = false;
    this.opts.pause.hide();
  }

  async start(): Promise<void> {
    await initPhysics();
    audio.setTrack('hole');
    this.enterHole();
    // Dev builds only (stripped from production): `?cheats` exposes a test hook on `window`.
    // Written inline (not as a method) so the whole block is dead-code-eliminated in production.
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('cheats')) {
      const actorInfo = (a: Actor) => ({
        id: a.windup.id,
        pos: a.windup.position(),
        status: a.windup.status,
        key: a.windup.key.key,
        frozen: a.windup.key.frozen,
        immune: a.windup.immune,
        toppleProgress: a.windup.toppleProgress,
      });
      (window as unknown as { golfwars: object }).golfwars = {
        /** Completes the current hole with the given total strokes. */
        holeOut: (strokes: number) => {
          if (this.round.phase !== 'playing') return false;
          while (this.round.strokes < strokes) this.round = recordStroke(this.round);
          this.onHoled();
          return true;
        },
        state: () => ({
          phase: this.round.phase,
          hole: this.round.index,
          strokes: this.round.strokes,
          ball: this.sim.position(),
          ballState: this.sim.state,
          player: actorInfo(this.player),
          dummies: this.dummies.map(actorInfo),
          cameraYaw: this.stage.rig.yaw,
          canShoot: this.canShoot(),
        }),
        /** Orbits the camera by the given yaw / pitch offsets (radians). */
        orbitCamera: (dYaw: number, dPitch = 0) => this.stage.rig.orbit(dYaw, dPitch),
        /** Tutorial test hooks: put the Windup / the ball somewhere on the floor. */
        tp: (x: number, z: number) => {
          this.player.windup.setPosition([x, 0, z]);
          this.player.snap();
        },
        ballAt: (x: number, z: number) => this.sim.teleport([x, 0.152, z]),
        tutorial: () => ({
          step: this.tutorial?.step?.id ?? null,
          index: this.tutorial?.index ?? -1,
          finished: this.tutorial?.finished ?? false,
        }),
        /** Turns the camera (and so the aim) to look at a world point from the Windup. */
        aimCameraAt: (x: number, z: number) => {
          const p = this.player.windup.position();
          this.stage.rig.yaw = Math.atan2(-(x - p[0]), -(z - p[2]));
        },
      };
    }
  }

  /** Loads the round's current hole and shows its intro banner. */
  private enterHole(): void {
    this.hole = this.holes[this.round.index]!;
    this.player?.dispose(this.actorsGroup);
    for (const d of this.dummies) d.dispose(this.actorsGroup);
    this.dummies = [];
    this.sim?.dispose();
    this.scratch?.dispose();
    this.sim = new GolfSim(this.hole);
    this.scratch = new GolfSim(this.hole);

    if (this.courseGroup) this.stage.scene.remove(this.courseGroup);
    this.courseGroup = buildHoleMeshes(this.hole, { crates: !!this.tutorial });
    this.crates = this.courseGroup.crates;
    this.stage.scene.add(this.courseGroup);
    if (this.scenery) this.stage.scene.remove(this.scenery);
    this.scenery = buildScenery(this.hole, this.sim.loaded.bounds);
    this.stage.scene.add(this.scenery);
    this.inventory = new GadgetInventory(this.sim.loaded.crates, () => 0.6); // 0.6 = the Desk Fan
    this.effects = new GadgetEffects(this.sim.world);
    this.usedGadget = false;
    this.gadgetQueued = false;

    const b = this.sim.loaded.bounds;
    this.table.position.set((b.minX + b.maxX) / 2, b.minY - 0.5 - 0.01, (b.minZ + b.maxZ) / 2);
    this.stage.fitShadows(
      (b.minX + b.maxX) / 2,
      (b.minZ + b.maxZ) / 2,
      (b.maxX - b.minX) / 2,
      (b.maxZ - b.minZ) / 2,
    );

    this.curPos = this.prevPos = this.sim.position();
    // Face the cup from the tee (or the hole's own startYaw, for doglegs).
    const [tx, , tz] = this.hole.tee;
    const [cx, , cz] = this.hole.cup.position;
    this.stage.rig.yaw =
      this.hole.startYaw === undefined
        ? Math.atan2(-(cx - tx), -(cz - tz))
        : (this.hole.startYaw * Math.PI) / 180;
    this.controls.resetAim();
    this.spawnActors();
    this.swingQueued = false;
    const [px, py, pz] = this.player.cur;
    this.stage.rig.snapTo(px, py + CAMERA_HEIGHT, pz);
    if (this.tutorial) {
      // The tee is right behind a wall: look down steeply so the Windup and ball stay in view.
      this.stage.rig.pitch = (66 * Math.PI) / 180;
      this.stage.rig.distance = 8;
    }
    this.phaseTimer = this.tutorial ? 0.5 : INTRO_SECONDS;
    if (!this.tutorial) {
      this.hud.setBanner(
        holeIntroText(this.round),
        `Hole ${this.round.index + 1} of ${this.round.holes.length}`,
      );
      audio.play('holeStart');
    }
    this.updateHud();
  }

  /** The player (beside the ball, facing the aim direction) and, on hole 1, the practice dummies. */
  private spawnActors(): void {
    const win = new Windup(this.nextId++, this.sim.world, this.sim.loaded, [0, 0, 0]);
    if (this.tutorial) win.setPosition(TUTORIAL_START);
    else win.respawnNear(this.sim.position(), this.stage.rig.yaw);
    this.player = new Actor(win, PLAYER_COLOR, this.actorsGroup, savedModel());
    if (this.tutorial) {
      const d = new Windup(this.nextId++, this.sim.world, this.sim.loaded, TUTORIAL_DUMMY, 0);
      this.dummies.push(new Actor(d, DUMMY_COLORS[0]!, this.actorsGroup, 1));
      return;
    }
    if (this.round.index !== 0 || this.holes[0]?.theme) return;
    DUMMY_SPOTS.forEach((spot, i) => {
      const d = new Windup(this.nextId++, this.sim.world, this.sim.loaded, spot, 0);
      this.dummies.push(new Actor(d, DUMMY_COLORS[i % DUMMY_COLORS.length]!, this.actorsGroup));
    });
  }

  private shootYaw(aimOffset: number): number {
    return this.stage.rig.yaw + aimOffset;
  }

  private shoot(power: number, aimOffset: number): void {
    if (
      this.round.phase === 'playing' &&
      this.canShoot() &&
      this.sim.shoot(this.shootYaw(aimOffset), power)
    ) {
      this.player.model.playShot();
      audio.play('swing', { power });
      audio.play('hit', { power });
      this.round = recordStroke(this.round);
      this.controls.resetAim();
      this.updateHud();
    }
  }

  /** Shots need: round in play, ball at rest, the Windup within reach and on its feet. */
  private canShoot(): boolean {
    const w = this.player.windup;
    return (
      this.round.phase === 'playing' &&
      this.sim.state === 'resting' &&
      !w.key.frozen &&
      w.status !== 'topple' &&
      inBallReach(w.position(), this.sim.position())
    );
  }

  private updateHud(): void {
    const h = currentHole(this.round);
    this.hud.setInfo({
      hole: this.round.index + 1,
      holes: this.round.holes.length,
      name: h.name,
      par: h.par,
      strokes: this.round.strokes,
    });
  }

  private onHoled(): void {
    this.round = recordHoled(this.round);
    const result = this.round.results.at(-1)!;
    audio.play('cup');
    this.stage.rig.shake(0.3);
    if (!this.tutorial) {
      this.hud.setBanner(holeEndText(result), `${this.hole.name} complete`);
      audio.play('holeEnd');
    }
    this.phaseTimer = this.tutorial ? 0.8 : HOLE_END_SECONDS;
    this.updateHud();
  }

  /** Advances the intro / hole-end banner phases; shows the scorecard at the end. */
  private tickPhase(dt: number): void {
    const { phase } = this.round;
    if (phase !== 'hole-intro' && phase !== 'hole-end') return;
    this.phaseTimer -= dt;
    if (this.phaseTimer > 0) return;
    if (phase === 'hole-intro') {
      this.round = beginPlay(this.round);
      this.hud.setBanner(null);
      if (this.tutorial) this.renderTutorialBox();
    } else if (this.tutorial) {
      this.phaseTimer = Infinity; // the lesson ends on its own "You're ready" card
    } else {
      this.round = advance(this.round);
      if (this.round.phase === 'finished') {
        this.hud.setBanner(null);
        this.hud.showScorecard(scorecard(this.round), () => this.playAgain(), this.opts.courseName);
      } else {
        this.enterHole();
      }
    }
  }

  private playAgain(): void {
    this.round = restartRound(this.round);
    this.hud.showScorecard(null);
    this.enterHole();
  }

  private buildInput(): WindupInput {
    const k = this.stage.keys;
    const playing = this.round.phase === 'playing';
    if (!playing) return NO_INPUT;
    const input: WindupInput = {
      moveX: k.axis('KeyA', 'KeyD'),
      moveZ: k.axis('KeyS', 'KeyW'),
      cameraYaw: this.stage.rig.yaw,
      sprint: k.isDown('ShiftLeft') || k.isDown('ShiftRight'),
      gadget: this.gadgetQueued,
      jump: k.isDown('Space'),
      swing: this.swingQueued,
      aimYaw: this.controls.charging ? this.shootYaw(this.controls.aimOffset) : null,
    };
    this.swingQueued = false;
    this.gadgetQueued = false;
    return input;
  }

  /** One fixed 1/60 s tick: Windups, bonks, then the ball. */
  private tick(): void {
    const actors = [this.player, ...this.dummies];
    for (const a of actors) a.begin();
    this.prevPos = this.sim.position();

    const input = this.buildInput();
    this.sprintingNow = input.sprint && (input.moveX !== 0 || input.moveZ !== 0);
    const ev = this.player.windup.step(input);
    for (const d of this.dummies) d.windup.step();
    const hits = resolveBonks(actors.map((a) => a.windup));
    if (hits.length > 0) {
      audio.play('bonk');
      this.stage.rig.shake(0.25);
    }
    if (this.round.phase === 'playing') this.gadgetTick(input.gadget);
    for (const a of actors) a.end();
    if (ev.fell) this.respawnPlayer();

    this.effects.step(this.sim.tick, new Map([[0, this.sim.ballRef]]), []);
    const sev = this.sim.step();
    this.curPos = this.sim.position();
    if (sev.outOfBounds) {
      this.round = recordPenalty(this.round, PHYSICS.outOfBoundsPenalty);
      this.prevPos = this.curPos;
      this.hud.showToast('Out of bounds! +1 stroke');
      audio.play('oob');
      this.updateHud();
    }
    if (sev.holed) {
      if (this.tutorial && this.tutorial.step?.id !== 'sink') {
        // A lucky early hole-out: put the ball back so the lesson can go on.
        this.sim.teleport([0, 0.152, 3]);
        this.hud.showToast('Nice shot! The ball was put back so you can finish the lesson.');
      } else this.onHoled();
    }
  }

  /** Crates and the one-slot gadget (the tutorial and any crate on an offline hole). */
  private gadgetTick(use: boolean): void {
    const w = this.player.windup;
    const got = this.inventory.pickup(0, w.position(), this.sim.tick);
    if (got) {
      audio.play('pickup');
      this.hud.showToast(`${GADGET_INFO[got].name}! Press Q to use it`);
    }
    if (use && !w.key.frozen && w.status !== 'topple') {
      const g = this.inventory.take(0, this.sim.tick);
      if (g) {
        this.usedGadget = true;
        this.effects.activate(
          g,
          { slot: 0, feet: w.position(), yaw: w.yaw },
          this.sim.tick,
          new Map([[0, this.sim.ballRef]]),
        );
        audio.play(g);
      }
    }
  }

  /** The Windup fell off the table: back beside its ball, no penalty. */
  private respawnPlayer(): void {
    this.player.windup.respawnNear(this.sim.position(), this.stage.rig.yaw);
    this.player.snap();
    this.hud.showToast('Fell off the table! Back to your ball (no penalty)');
  }

  frame(dt: number): void {
    if (this.paused) return;
    this.acc += dt;
    while (this.acc >= STEP_DT) {
      this.tick();
      this.acc -= STEP_DT;
    }
    const alpha = this.acc / STEP_DT;
    const x = this.prevPos[0] + (this.curPos[0] - this.prevPos[0]) * alpha;
    const y = this.prevPos[1] + (this.curPos[1] - this.prevPos[1]) * alpha;
    const z = this.prevPos[2] + (this.curPos[2] - this.prevPos[2]) * alpha;
    this.ballMesh.position.set(x, y, z);
    const q = this.sim.rotation();
    this.ballMesh.quaternion.copy(new Quaternion(q[0], q[1], q[2], q[3]));

    const [px, py, pz] = this.player.render(alpha, dt, this.sprintingNow);
    for (const d of this.dummies) d.render(alpha, dt, false);

    // Camera: after a shot follow the ball until it rests, then go back to the Windup.
    if (this.sim.state === 'resting') this.stage.rig.setFollow(px, py + CAMERA_HEIGHT, pz);
    else this.stage.rig.setFollow(x, y, z);

    this.tickPhase(dt);
    const canShoot = this.canShoot();
    this.controls.setEnabled(canShoot);
    this.controls.update(dt);
    this.hud.setPower(this.controls.charging ? this.controls.power : null);

    const w = this.player.windup;
    this.hud.setKey(w.key.key, w.key.frozen);
    this.hud.setPrompt(this.promptText(canShoot));

    // Ring on the floor around a resting ball: green when the Windup is close enough to hit it.
    const showRing = this.round.phase === 'playing' && this.sim.state === 'resting';
    this.ring.visible = showRing;
    if (showRing) {
      this.ring.position.set(x, y - PHYSICS.ball.radius + 0.02, z);
      (this.ring.material as MeshBasicMaterial).color.setHex(
        canShoot ? RING_COLOR_READY : RING_COLOR_FAR,
      );
    }

    if (canShoot) {
      const power = this.controls.charging ? this.controls.power : this.controls.lastPower;
      const yaw = this.shootYaw(this.controls.aimOffset);
      const prev = previewShot(this.scratch, this.sim.position(), yaw, Math.max(power, 0.05));
      this.aim.set(prev.points);
    } else {
      this.aim.hide();
    }

    this.extras(dt, [x, y, z], w);
    const p = this.sim.position();
    const v = this.sim.velocity();
    const wp = w.position();
    this.stage.debug.update(
      dt,
      this.sim.world,
      `ball ${p.map((n) => n.toFixed(2)).join(', ')}\nspeed ${Math.hypot(...v).toFixed(2)} m/s ${this.sim.state}\nsurface ${this.sim.surface ?? 'air'}\n` +
        `windup ${wp.map((n) => n.toFixed(2)).join(', ')} ${w.status}${w.onGround ? '' : ' (air)'}\nkey ${w.key.key.toFixed(2)}${w.key.frozen ? ' FROZEN' : ''}`,
    );
  }

  /** Crates, gadget effects, sounds, FPS counter and the tutorial prompts. */
  private extras(dt: number, ball: Vec3, w: Windup): void {
    const now = performance.now() / 1000;
    const mask = this.inventory.crateMask(this.sim.tick);
    this.crates.forEach((c, i) => {
      c.visible = (mask & (1 << i)) !== 0;
      if (c.visible) animateCrate(c, this.sim.loaded.crates[i]?.[1] ?? 0.3, now, i * 1.7);
    });
    this.hud.setGadget(this.inventory.heldBy(0));
    const v = this.sim.velocity();
    this.fx.update({
      effects: this.effects.net(),
      players: [
        {
          slot: 0,
          windup: {
            pos: w.position(),
            yaw: w.yaw,
            status: w.status,
            immune: false,
            anim: 0,
            key: w.key.key,
            speed: 0,
          },
          ball: { pos: ball, vel: v, phase: this.sim.state },
        },
      ],
      renderTick: this.sim.tick,
      time: now,
      dt,
    });

    // Sounds: ball roll and bounces, key ratchet while rewinding, freeze.
    const speed = Math.hypot(v[0], v[2]);
    audio.setRoll(this.sim.state === 'moving' && this.sim.surface ? speed : 0);
    const dv = Math.hypot(
      v[0] - this.lastBallVel[0],
      v[1] - this.lastBallVel[1],
      v[2] - this.lastBallVel[2],
    );
    if (dv > 2.5 && this.sim.state === 'moving')
      audio.play('bounce', { power: Math.min(1, dv / 10) });
    this.lastBallVel = v;
    const key = w.key.key;
    this.ratchetT -= dt;
    if (key > this.lastKey + 0.0005 && this.ratchetT <= 0) {
      audio.play('ratchet', { power: key });
      this.ratchetT = 0.1;
    }
    if (key <= 0 && this.lastKey > 0) audio.play('freeze');
    this.lastKey = key;

    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      this.hud.setFps(settings.get().showFps ? this.fpsFrames / this.fpsAcc : null);
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }

    if (this.tutorial) this.tutorialTick(w);
  }

  private tutorialTick(w: Windup): void {
    if (this.round.phase !== 'playing' && this.round.phase !== 'hole-end') return;
    const t = this.tutorial!;
    const b = this.sim.position();
    const p = w.position();
    const post = this.sim.loaded.windingPosts[0];
    const before = t.index;
    t.update({
      ballDistance: Math.hypot(b[0] - p[0], b[2] - p[2]),
      ballResting: this.sim.state === 'resting',
      strokes:
        this.round.phase === 'hole-end' ? Math.max(1, this.round.strokes) : this.round.strokes,
      key: w.key.key,
      sprinting: this.sprintingNow,
      postDistance: post ? Math.hypot(post[0] - p[0], post[2] - p[2]) : 99,
      dummyDown: this.dummies.some((d) => d.windup.status === 'topple'),
      hasGadget: this.inventory.heldBy(0) !== null,
      usedGadget: this.usedGadget,
      holed: this.round.phase === 'hole-end',
    });
    if (t.index !== before) audio.play('pickup');
    this.renderTutorialBox();
  }

  private tutorialKey = '';

  private renderTutorialBox(): void {
    const t = this.tutorial!;
    const key = `${t.index}`;
    if (key === this.tutorialKey) return;
    this.tutorialKey = key;
    this.tutorialBox ??= h('div', { id: 'tutorial' });
    if (!this.tutorialBox.isConnected) document.body.appendChild(this.tutorialBox);
    const step = t.step;
    if (!step) {
      this.hud.setPrompt(null);
      this.tutorialBox.replaceChildren(
        h(
          'div',
          { class: 'tut-card done' },
          h('h2', {}, "You're ready!"),
          h(
            'p',
            {},
            'You walked, hit, sprinted, rewound, bonked, grabbed a gadget and sank the ball. Now go and bonk your friends.',
          ),
          h(
            'div',
            { class: 'row' },
            h(
              'button',
              { id: 'tutorial-exit', class: 'primary', onclick: () => this.opts.onExit() },
              'Back to title',
            ),
          ),
        ),
      );
      return;
    }
    this.tutorialBox.replaceChildren(
      h(
        'div',
        { class: 'tut-card' },
        h(
          'div',
          { class: 'tut-step' },
          `Step ${t.index + 1} of ${TUTORIAL_STEPS.length}: ${step.title}`,
        ),
        h('div', { class: 'tut-text', id: 'tutorial-text' }, step.prompt),
        h(
          'div',
          { class: 'tut-dots' },
          ...TUTORIAL_STEPS.map((_, i) =>
            h('span', { class: i < t.index ? 'done' : i === t.index ? 'now' : '' }),
          ),
        ),
      ),
    );
  }

  private promptText(canShoot: boolean): string | null {
    if (this.tutorial) return null;
    if (this.round.phase !== 'playing') return null;
    const w = this.player.windup;
    if (w.status === 'topple') return 'Bonked!';
    if (w.key.frozen) return 'Key unwound! Stand still, or find a Winding Post';
    if (this.controls.charging) return null;
    if (canShoot) return 'Hold left mouse to charge, release to hit';
    if (this.sim.state === 'resting') return 'Walk up to your ball to hit it';
    return null;
  }
}

function savedModel(): number {
  const n = Number(localStorage.getItem('golfwars.windup'));
  return Number.isInteger(n) && n >= 0 && n < 4 ? n : 0;
}
