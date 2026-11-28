import { PLAYER_COLORS, initPhysics, normalizeRoomCode, type LagConfig } from '@golfwars/shared';
import { PRACTICE_HOLES, TUTORIAL_HOLE, type Hole } from '@golfwars/courses';
import { audio } from './audio/audio.js';
import { Game } from './game.js';
import { Connection, SERVER_URL, loadSession, type RoomState } from './net/connection.js';
import { lagFromUrl } from './net/lagPresets.js';
import { OnlineGame } from './onlineGame.js';
import { createStage, type Stage } from './scene.js';
import { LobbyUi } from './ui/lobby.js';
import { PauseMenu } from './ui/pauseMenu.js';
import { SettingsPanel } from './ui/settingsPanel.js';
import { Turntable } from './ui/turntable.js';
import { NetPanel } from './ui/netPanel.js';

/** Menu -> lobby -> match, plus the offline solo mode. Owns the stage and the connection. */
export class App {
  private readonly stage: Stage;
  private readonly ui: LobbyUi;
  private readonly panel: NetPanel;
  private readonly pause = new PauseMenu();
  private readonly settingsPanel = new SettingsPanel();
  private readonly turntable: Turntable;
  private titleClock = 0;
  private previewFixed = false;
  private lag: LagConfig = lagFromUrl();
  private conn: Connection | null = null;
  private online: OnlineGame | null = null;
  private solo: Game | null = null;
  /** Rapier's WASM must be ready before any local simulation is built. */
  private readonly physicsReady = initPhysics();

  constructor() {
    this.stage = createStage(document.getElementById('app')!);
    this.turntable = new Turntable(this.stage);
    // One render loop for everything: the title/lobby turntable, an online match or a solo game.
    this.stage.start((dt) => this.frame(dt));
    // Every button click gets a soft UI click.
    document.addEventListener('click', (e) => {
      if ((e.target as HTMLElement | null)?.closest('button')) audio.play('click');
    });
    this.panel = new NetPanel((c) => {
      this.lag = c;
      if (this.conn) this.conn.lag.config = { ...c };
    }, this.lag);
    this.ui = new LobbyUi(
      {
        create: (nick) =>
          void this.enter((c) => c.create({ nickname: nick, windup: savedWindup() })),
        join: (code, nick) =>
          void this.enter((c) => c.join(code, { nickname: nick, windup: savedWindup() })),
        solo: () => void this.startSolo(PRACTICE_HOLES, 'Practice', false),
        tutorial: () => void this.startSolo([TUTORIAL_HOLE], 'How to play', true),
        settings: () => this.settingsPanel.show(),
      },
      {
        setNick: (n) => this.conn?.send('nick', { nickname: n }),
        setColor: (color) => this.conn?.send('color', { color }),
        setWindup: (windup) => {
          localStorage.setItem('golfwars.windup', String(windup));
          this.conn?.send('windup', { windup });
        },
        setCourse: (course) => this.conn?.send('course', { course }),
        setReady: (ready) => this.conn?.send('ready', { ready }),
        start: () => this.conn?.send('start'),
        leave: () => this.leaveRoom(),
      },
    );
    this.ui.onPreview = (windup, color) => {
      this.previewFixed = windup !== null;
      this.titleClock = 0;
      if (windup === null) {
        this.showTitleModel();
        return;
      }
      this.turntable.show(windup, color);
    };
    const q = normalizeRoomCode(new URLSearchParams(location.search).get('room') ?? '');
    if (q) this.ui.prefillCode(q);
    void this.boot(q);
  }

  /** Per-frame: the turntable and (when running) the online game. */
  private frame(dt: number): void {
    if (this.online) this.online.frame(dt);
    this.solo?.frame(dt);
    const inGame = !!this.solo || this.conn?.state?.phase === 'match';
    if (inGame) {
      this.turntable.hide();
      return;
    }
    if (!this.previewFixed) {
      this.titleClock += dt;
      if (this.titleClock > 4) {
        this.titleClock = 0;
        this.titleIndex++;
        this.showTitleModel();
      }
    }
    this.turntable.update(dt);
  }

  private titleIndex = 0;

  /** The title screen shows the four Windups in turn, in rotating colours. */
  private showTitleModel(): void {
    const saved = Number(localStorage.getItem('golfwars.windup'));
    const model =
      this.titleIndex === 0 && Number.isInteger(saved) ? saved % 4 : this.titleIndex % 4;
    this.turntable.show(
      model,
      PLAYER_COLORS[(this.titleIndex * 3 + 1) % PLAYER_COLORS.length]!.hex,
    );
    audio.setTrack('lobby');
  }

  private async boot(linkedRoom: string | null): Promise<void> {
    // A page refresh in the middle of a room: try to take the old seat back.
    const saved = loadSession();
    if (saved && (!linkedRoom || linkedRoom === saved.roomId)) {
      this.ui.setOverlay('Reconnecting...');
      const conn = this.newConnection();
      if (await conn.resume()) {
        this.ui.setOverlay(null);
        return;
      }
      this.conn = null;
    }
    this.showTitleModel();
    this.ui.showMenu(
      linkedRoom
        ? `You were invited to room ${linkedRoom}. Pick a nickname and press Join room.`
        : '',
    );
  }

  private newConnection(): Connection {
    const conn = new Connection(this.lag);
    this.conn = conn;
    conn.onStateChange = () => this.sync(conn);
    conn.onConnState = (s) => {
      if (this.conn !== conn) return;
      this.ui.setOverlay(s === 'reconnecting' ? 'Connection lost. Reconnecting...' : null);
    };
    conn.onClosed = (reason) => {
      if (this.conn !== conn) return;
      this.online?.end();
      this.conn = null;
      this.ui.showMenu(reason === 'left' ? '' : reason);
    };
    return conn;
  }

  private async enter(go: (c: Connection) => Promise<void>): Promise<void> {
    this.ui.showError('');
    const conn = this.newConnection();
    try {
      await go(conn);
    } catch (e) {
      this.conn = null;
      this.ui.showMenu(describeError(e));
    }
  }

  private leaveRoom(): void {
    this.conn?.leave();
    this.online?.end();
    this.conn = null;
    this.ui.showMenu();
  }

  /** Room state changed: show the lobby or hand over to the match. */
  private sync(conn: Connection): void {
    if (this.conn !== conn) return;
    const state: RoomState = conn.state;
    if (!state?.players) return;
    if (state.phase === 'lobby') {
      this.online?.end();
      audio.setTrack('lobby');
      this.ui.renderLobby(state, conn.sessionId, conn.clockSync.smoothedRtt);
    } else {
      this.ui.hideAll();
      void this.enterMatch(conn);
    }
  }

  private async enterMatch(conn: Connection): Promise<void> {
    await this.physicsReady;
    if (this.conn !== conn || conn.state?.phase !== 'match') return;
    this.turntable.hide();
    if (!this.online) {
      this.online = new OnlineGame(this.stage, this.panel, {
        pause: this.pause,
        settingsPanel: this.settingsPanel,
        leave: () => this.leaveRoom(),
      });
    }
    this.online.bind(conn);
    this.online.begin();
    this.online.onStateChange();
  }

  private async startSolo(holes: Hole[], courseName: string, tutorial: boolean): Promise<void> {
    this.ui.hideAll();
    this.turntable.hide();
    const game = new Game(this.stage, {
      holes,
      courseName,
      tutorial,
      pause: this.pause,
      settingsPanel: this.settingsPanel,
      // Simplest clean way back to the title screen: reload the page.
      onExit: () => (location.href = location.pathname),
    });
    await game.start();
    this.solo = game;
  }
}

function savedWindup(): number {
  const n = Number(localStorage.getItem('golfwars.windup'));
  return Number.isInteger(n) && n >= 0 && n < 4 ? n : 0;
}

function describeError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/not found|invalid/i.test(msg))
    return 'No room with that code. Check the letters and try again.';
  if (/locked/i.test(msg)) return 'That match has already started.';
  if (/full|maxClients/i.test(msg)) return 'That room is full (8 players).';
  if (/version|protocol/i.test(msg)) return msg;
  if (/started/i.test(msg)) return msg;
  return `Could not reach the game server at ${SERVER_URL}. Is it running?`;
}
