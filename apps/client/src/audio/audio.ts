import { settings, type Settings } from '../settings.js';

/** Everything the game can make a sound for. Every sound is synthesised in code (no audio files). */
export type SfxName =
  | 'swing'
  | 'hit'
  | 'cup'
  | 'bounce'
  | 'bonk'
  | 'topple'
  | 'ratchet'
  | 'freeze'
  | 'bubble'
  | 'gum'
  | 'fan'
  | 'magnet'
  | 'pickup'
  | 'holeStart'
  | 'holeEnd'
  | 'click'
  | 'pop'
  | 'steam'
  | 'toaster'
  | 'warn'
  | 'oob';

export interface PlayOpts {
  /** 0..1 strength (hit power, bounce speed). */
  power?: number;
  /** Positional falloff: gain 0..1 and stereo pan -1..1 (see `spatial`). */
  gain?: number;
  pan?: number;
}

const mtof = (m: number): number => 440 * 2 ** ((m - 69) / 12);

/** Distance falloff and left/right pan of a sound at `src` for a listener at `ear` facing `yaw`. */
export function spatial(
  ear: readonly number[],
  yaw: number,
  src: readonly number[],
): { gain: number; pan: number } {
  const dx = src[0]! - ear[0]!;
  const dz = src[2]! - ear[2]!;
  const d = Math.hypot(dx, dz);
  // Camera right vector for yaw (0 = looking down -z) is (cos yaw, -sin yaw).
  const right = d > 0.01 ? (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d : 0;
  return { gain: 1 / (1 + (d / 7) ** 2), pan: Math.max(-1, Math.min(1, right * 0.8)) };
}

type Note = [step: number, midi: number, len: number];

/** Music box (lobby / results): a 16-step waltz-ish loop in C major, two bars of 8 steps. */
const BOX_THEME: Note[] = [
  [0, 79, 2],
  [1, 76, 1],
  [2, 72, 1],
  [3, 76, 1],
  [4, 79, 2],
  [6, 84, 2],
  [8, 83, 2],
  [9, 79, 1],
  [10, 74, 1],
  [11, 79, 1],
  [12, 83, 2],
  [14, 86, 2],
  [16, 84, 2],
  [17, 81, 1],
  [18, 77, 1],
  [19, 81, 1],
  [20, 84, 2],
  [22, 88, 2],
  [24, 86, 2],
  [25, 83, 1],
  [26, 79, 1],
  [27, 74, 1],
  [28, 79, 4],
];
const BOX_BASS: Note[] = [
  [0, 48, 2],
  [8, 43, 2],
  [16, 53, 2],
  [24, 43, 2],
];

/** Toy piano (in-hole): a bouncy 4/4 loop, 32 steps of eighth notes. */
const PIANO_THEME: Note[] = [
  [0, 72, 1],
  [1, 76, 1],
  [2, 79, 1],
  [3, 76, 1],
  [4, 72, 1],
  [5, 76, 1],
  [6, 79, 2],
  [8, 71, 1],
  [9, 74, 1],
  [10, 79, 1],
  [11, 74, 1],
  [12, 71, 1],
  [13, 74, 1],
  [14, 77, 2],
  [16, 69, 1],
  [17, 72, 1],
  [18, 76, 1],
  [19, 72, 1],
  [20, 69, 1],
  [21, 72, 1],
  [22, 76, 2],
  [24, 67, 1],
  [25, 71, 1],
  [26, 74, 1],
  [27, 71, 1],
  [28, 67, 1],
  [29, 74, 1],
  [30, 79, 2],
];
const PIANO_BASS: Note[] = [
  [0, 48, 1],
  [4, 55, 1],
  [8, 43, 1],
  [12, 50, 1],
  [16, 45, 1],
  [20, 52, 1],
  [24, 43, 1],
  [28, 50, 1],
];

type Track = 'lobby' | 'hole';

/**
 * Web Audio synthesiser: sound effects, two music loops and a mixer (master / music / sfx volume
 * and mute, from `settings`). The AudioContext is created only after a user gesture (`unlock`),
 * as browsers require; sounds requested before that are silently dropped and the wanted music
 * starts as soon as the context exists.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private noise: AudioBuffer | null = null;
  private track: Track | null = null;
  private tempo = 1;
  private nextStep = 0;
  private stepIndex = 0;
  private nextTime = 0;
  private timer = 0;
  private roll: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  private lastPlayed = new Map<string, number>();

  constructor() {
    const arm = (): void => this.unlock();
    window.addEventListener('pointerdown', arm, { once: true });
    window.addEventListener('keydown', arm, { once: true });
    settings.onChange((s) => this.applyMixer(s));
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /** Creates (or resumes) the AudioContext. Must be called from a user gesture. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.musicBus = ctx.createGain();
      this.sfxBus = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      this.musicBus.connect(this.master);
      this.sfxBus.connect(this.master);
      this.master.connect(comp).connect(ctx.destination);
      this.applyMixer(settings.get());
      // One second of white noise, reused by every noisy effect.
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      let seed = 12345;
      for (let i = 0; i < d.length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        d[i] = seed / 0x80000000 - 1;
      }
    }
    void this.ctx.resume().then(() => {
      if (this.track) this.startScheduler();
    });
  }

  private applyMixer(s: Settings): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.muted ? 0 : s.master, t, 0.02);
    this.musicBus.gain.setTargetAtTime(s.music * 0.5, t, 0.02);
    this.sfxBus.gain.setTargetAtTime(s.sfx, t, 0.02);
  }

  // ------------------------------------------------------------------- building blocks

  /** Output node for one sound: the sfx bus, or a gain + panner for positional sounds. */
  private out(o: PlayOpts): AudioNode {
    const ctx = this.ctx!;
    if (o.gain === undefined && o.pan === undefined) return this.sfxBus;
    const g = ctx.createGain();
    g.gain.value = o.gain ?? 1;
    const p = ctx.createStereoPanner();
    p.pan.value = o.pan ?? 0;
    g.connect(p).connect(this.sfxBus);
    return g;
  }

  private tone(
    dest: AudioNode,
    f: number,
    dur: number,
    o: { type?: OscillatorType; vol?: number; f2?: number; at?: number; attack?: number } = {},
  ): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (o.at ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t + dur);
    const g = ctx.createGain();
    const a = o.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(o.vol ?? 0.3, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private burst(
    dest: AudioNode,
    dur: number,
    o: {
      freq?: number;
      f2?: number;
      q?: number;
      type?: BiquadFilterType;
      vol?: number;
      at?: number;
      attack?: number;
    } = {},
  ): void {
    const ctx = this.ctx!;
    if (!this.noise) return;
    const t = ctx.currentTime + (o.at ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filt = ctx.createBiquadFilter();
    filt.type = o.type ?? 'bandpass';
    filt.frequency.setValueAtTime(o.freq ?? 1000, t);
    if (o.f2) filt.frequency.exponentialRampToValueAtTime(Math.max(40, o.f2), t + dur);
    filt.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(o.vol ?? 0.3, t + (o.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filt).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  // ------------------------------------------------------------------------ effects

  /** Plays a one-shot effect. Silent before the first user gesture. */
  play(name: SfxName, o: PlayOpts = {}): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    // Rate limit per sound so a burst of identical events cannot pile up.
    const now = performance.now();
    if (
      now - (this.lastPlayed.get(name) ?? -1e9) <
      (name === 'bounce' ? 70 : name === 'ratchet' ? 30 : 25)
    )
      return;
    this.lastPlayed.set(name, now);
    const d = this.out(o);
    const p = Math.max(0, Math.min(1, o.power ?? 0.5));
    switch (name) {
      case 'swing':
        // Whoosh of a club: rising band-pass noise, longer and brighter with power.
        this.burst(d, 0.12 + 0.12 * p, {
          freq: 500 + 900 * p,
          f2: 1800 + 2200 * p,
          q: 1.2,
          vol: 0.12 + 0.18 * p,
        });
        break;
      case 'hit':
        // Knock: a woody thump whose pitch and weight scale with power, plus a click.
        this.tone(d, 180 + 140 * p, 0.12, { f2: 90, vol: 0.25 + 0.4 * p, type: 'triangle' });
        this.burst(d, 0.04, { freq: 2400, q: 0.8, vol: 0.2 + 0.3 * p });
        this.tone(d, 880 + 600 * p, 0.05, { vol: 0.08 + 0.1 * p, type: 'square' });
        break;
      case 'cup':
        // The ball rattles down: three falling plinks and a soft thud.
        [0, 0.09, 0.19].forEach((at, i) =>
          this.tone(d, 1100 - i * 220, 0.12, { vol: 0.22, at, type: 'triangle' }),
        );
        this.tone(d, 120, 0.25, { vol: 0.4, at: 0.3, f2: 60 });
        break;
      case 'bounce':
        this.tone(d, 500 + 500 * p, 0.07, { vol: 0.08 + 0.2 * p, type: 'triangle', f2: 300 });
        break;
      case 'bonk':
        // Wood-block "tok" followed by a springy boing.
        this.tone(d, 420, 0.07, { vol: 0.45, type: 'square', f2: 260 });
        this.tone(d, 200, 0.4, { vol: 0.25, f2: 520, at: 0.05 });
        this.tone(d, 520, 0.3, { vol: 0.12, f2: 200, at: 0.1, type: 'triangle' });
        break;
      case 'topple':
        this.tone(d, 420, 0.5, { f2: 90, vol: 0.25, type: 'sawtooth' });
        [0.25, 0.33, 0.4].forEach((at) => this.burst(d, 0.05, { freq: 1500, q: 2, vol: 0.2, at }));
        break;
      case 'ratchet':
        // One click of the winding key; call it repeatedly while rewinding.
        this.burst(d, 0.025, { freq: 3200, q: 5, vol: 0.18 });
        this.tone(d, 1900 + 400 * p, 0.03, { vol: 0.05, type: 'square' });
        break;
      case 'freeze':
        // The mechanism winds down: slowing ticks and a falling tone.
        this.tone(d, 300, 0.9, { f2: 40, vol: 0.28, type: 'sawtooth' });
        [0, 0.08, 0.2, 0.38, 0.62].forEach((at) =>
          this.burst(d, 0.03, { freq: 2600, q: 4, vol: 0.2, at }),
        );
        break;
      case 'bubble':
        this.tone(d, 400, 0.18, { f2: 1200, vol: 0.2 });
        this.tone(d, 1600, 0.05, { vol: 0.12, at: 0.18, type: 'triangle' });
        break;
      case 'gum':
        this.burst(d, 0.3, { freq: 700, f2: 150, type: 'lowpass', q: 3, vol: 0.4 });
        this.tone(d, 260, 0.25, { f2: 70, vol: 0.2 });
        break;
      case 'fan':
        this.burst(d, 1.6, { freq: 400, f2: 1400, q: 0.7, vol: 0.3, attack: 0.25 });
        break;
      case 'magnet':
        this.tone(d, 110, 0.7, { vol: 0.25, type: 'sawtooth', f2: 220 });
        this.tone(d, 1800, 0.06, { vol: 0.15, at: 0.55, type: 'square' });
        this.burst(d, 0.04, { freq: 900, vol: 0.3, at: 0.55 });
        break;
      case 'pickup':
        [72, 76, 79, 84].forEach((m, i) =>
          this.tone(d, mtof(m), 0.2, { vol: 0.2, at: i * 0.07, type: 'triangle' }),
        );
        break;
      case 'holeStart':
        // Fanfare: tum-ta-ta-TAAA on toy trumpet-ish squares.
        [
          [60, 0],
          [64, 0.14],
          [67, 0.28],
          [72, 0.42],
        ].forEach(([m, at], i) =>
          this.tone(d, mtof(m!), i === 3 ? 0.5 : 0.14, { vol: 0.16, at: at!, type: 'square' }),
        );
        break;
      case 'holeEnd':
        [
          [72, 0],
          [76, 0.1],
          [79, 0.2],
          [84, 0.3],
          [79, 0.5],
          [84, 0.6],
        ].forEach(([m, at]) =>
          this.tone(d, mtof(m!), 0.3, { vol: 0.2, at: at!, type: 'triangle' }),
        );
        break;
      case 'click':
        this.tone(d, 1200, 0.04, { vol: 0.12, type: 'square', f2: 800 });
        break;
      case 'pop':
        this.tone(d, 700, 0.1, { vol: 0.3, f2: 200, type: 'triangle' });
        break;
      case 'steam':
        this.burst(d, 1.5, {
          freq: 3500,
          f2: 1800,
          q: 0.6,
          type: 'highpass',
          vol: 0.18,
          attack: 0.3,
        });
        break;
      case 'toaster':
        // Thunk of the lever and a spring "sproing".
        this.tone(d, 140, 0.12, { vol: 0.4, f2: 70 });
        this.tone(d, 300, 0.3, { vol: 0.2, f2: 900, at: 0.04, type: 'triangle' });
        break;
      case 'warn':
        this.tone(d, 880, 0.1, { vol: 0.15, type: 'square' });
        this.tone(d, 880, 0.1, { vol: 0.15, type: 'square', at: 0.16 });
        break;
      case 'oob':
        this.tone(d, 500, 0.4, { f2: 120, vol: 0.2, type: 'sawtooth' });
        break;
    }
  }

  /** Looping ball-roll rumble: call every frame with the ball's speed (m/s, 0 = stop). */
  setRoll(speed: number, o: PlayOpts = {}): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.noise) return;
    if (!this.roll) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 300;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.sfxBus);
      src.start();
      this.roll = { gain, filter };
    }
    const t = this.ctx.currentTime;
    const v = Math.min(1, speed / 12);
    this.roll.gain.gain.setTargetAtTime(
      speed > 0.3 ? (0.05 + 0.22 * v) * (o.gain ?? 1) : 0,
      t,
      0.06,
    );
    this.roll.filter.frequency.setTargetAtTime(200 + 900 * v, t, 0.06);
  }

  // -------------------------------------------------------------------------- music

  /** Starts (or switches to) a music loop; `null` stops the music. Takes effect after `unlock`. */
  setTrack(track: Track | null): void {
    if (track === this.track) return;
    this.track = track;
    this.stepIndex = 0;
    if (!track) {
      window.clearInterval(this.timer);
      this.timer = 0;
      return;
    }
    if (this.running) this.startScheduler();
  }

  /** Tempo multiplier (1 = normal). The in-hole theme is sped up in the last 20 s of the timer. */
  setTempo(t: number): void {
    this.tempo = t;
  }

  /** Speeds the in-hole loop up as the hole timer runs out (last 20 s: 1.0 -> 1.4). */
  setHoleTimeLeft(seconds: number): void {
    this.tempo = seconds > 20 ? 1 : 1 + 0.4 * Math.min(1, (20 - Math.max(0, seconds)) / 20);
  }

  private startScheduler(): void {
    window.clearInterval(this.timer);
    this.nextTime = this.ctx!.currentTime + 0.08;
    this.stepIndex = 0;
    this.timer = window.setInterval(() => this.schedule(), 40);
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.track) return;
    const lobby = this.track === 'lobby';
    const melody = lobby ? BOX_THEME : PIANO_THEME;
    const bass = lobby ? BOX_BASS : PIANO_BASS;
    const steps = lobby ? 32 : 32;
    // Seconds per step: waltz-ish box at 150 steps/min; piano eighths at 150 bpm.
    const stepLen = (lobby ? 0.2 : 0.18) / this.tempo;
    while (this.nextTime < ctx.currentTime + 0.15) {
      const s = this.stepIndex % steps;
      for (const [at, m, len] of melody)
        if (at === s) this.musicNote(m, len * stepLen, lobby, false, this.nextTime);
      for (const [at, m, len] of bass)
        if (at === s) this.musicNote(m, len * stepLen, lobby, true, this.nextTime);
      this.nextTime += stepLen;
      this.stepIndex++;
    }
  }

  /** One note of the music. Music box: pure bell with an octave partial. Toy piano: bright, short and clicky. */
  private musicNote(midi: number, len: number, box: boolean, bass: boolean, when: number): void {
    const ctx = this.ctx!;
    const at = Math.max(0, when - ctx.currentTime);
    const dest = this.musicBus;
    const f = mtof(midi);
    if (box) {
      this.tone(dest, f, bass ? 0.9 : 1.1, {
        vol: bass ? 0.3 : 0.35,
        at,
        type: 'sine',
        attack: 0.002,
      });
      if (!bass) this.tone(dest, f * 4, 0.25, { vol: 0.08, at, type: 'sine', attack: 0.002 });
    } else {
      const dur = bass ? 0.35 : Math.min(0.5, len * 1.4 + 0.12);
      this.tone(dest, f, dur, {
        vol: bass ? 0.4 : 0.3,
        at,
        type: bass ? 'triangle' : 'square',
        attack: 0.002,
      });
      if (!bass) {
        this.tone(dest, f * 2.01, dur * 0.5, { vol: 0.1, at, type: 'triangle', attack: 0.001 });
        this.burst(dest, 0.02, { freq: 3500, q: 2, vol: 0.05, at });
      }
    }
  }
}

/** The one shared engine. */
export const audio = new AudioEngine();
