/** Player settings, persisted in localStorage. Plain observable object; no framework. */
export interface Settings {
  /** 0..1 each. */
  master: number;
  music: number;
  sfx: number;
  muted: boolean;
  /** Camera orbit speed multiplier (0.3 .. 2.5). */
  mouseSens: number;
  invertOrbit: boolean;
  showFps: boolean;
  reducedShake: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  master: 0.8,
  music: 0.6,
  sfx: 0.9,
  muted: false,
  mouseSens: 1,
  invertOrbit: false,
  showFps: false,
  reducedShake: false,
};

const KEY = 'golfwars.settings';

const clamp = (n: unknown, lo: number, hi: number, d: number): number =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;

/** Reads settings from raw JSON, falling back to defaults for anything missing or invalid. */
export function parseSettings(raw: string | null): Settings {
  let o: Record<string, unknown> = {};
  try {
    const v: unknown = raw ? JSON.parse(raw) : {};
    if (v && typeof v === 'object') o = v as Record<string, unknown>;
  } catch {
    /* ignore */
  }
  const d = DEFAULT_SETTINGS;
  return {
    master: clamp(o.master, 0, 1, d.master),
    music: clamp(o.music, 0, 1, d.music),
    sfx: clamp(o.sfx, 0, 1, d.sfx),
    muted: o.muted === true,
    mouseSens: clamp(o.mouseSens, 0.3, 2.5, d.mouseSens),
    invertOrbit: o.invertOrbit === true,
    showFps: o.showFps === true,
    reducedShake: o.reducedShake === true,
  };
}

type Listener = (s: Settings) => void;

class SettingsStore {
  private value: Settings;
  private readonly listeners = new Set<Listener>();

  constructor() {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(KEY);
    } catch {
      /* private mode */
    }
    this.value = parseSettings(raw);
  }

  get(): Readonly<Settings> {
    return this.value;
  }

  set(patch: Partial<Settings>): void {
    this.value = parseSettings(JSON.stringify({ ...this.value, ...patch }));
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value));
    } catch {
      /* ignore */
    }
    for (const l of this.listeners) l(this.value);
  }

  onChange(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export const settings = new SettingsStore();
