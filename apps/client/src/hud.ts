import { GADGET_INFO, formatToPar, type GadgetType, type Scorecard } from '@golfwars/shared';
import { gadgetIcon } from './ui/gadgetIcons.js';

/** Plain DOM overlay: stroke counter, power meter, toasts, banners and the scorecard. */
export class Hud {
  private readonly root = document.createElement('div');
  private readonly strokes = document.createElement('div');
  private readonly meter = document.createElement('div');
  private readonly meterFill = document.createElement('div');
  private readonly meterText = document.createElement('div');
  private readonly keyBox = document.createElement('div');
  private readonly keyFill = document.createElement('div');
  private readonly keyLabel = document.createElement('div');
  private readonly prompt = document.createElement('div');
  private readonly toast = document.createElement('div');
  private readonly banner = document.createElement('div');
  private readonly card = document.createElement('div');
  private readonly gadget = document.createElement('div');
  private readonly hazard = document.createElement('div');
  private readonly fps = document.createElement('div');
  private gadgetShown: GadgetType | null | undefined = undefined;
  private toastTimer = 0;
  private infoKey = '';

  constructor() {
    this.root.id = 'hud';
    this.strokes.id = 'hud-strokes';
    this.meter.id = 'hud-meter';
    this.meter.hidden = true;
    this.meterFill.id = 'hud-meter-fill';
    this.meterText.id = 'hud-meter-text';
    this.meter.append(this.meterFill, this.meterText);
    this.keyBox.id = 'hud-key';
    const keyIcon = document.createElement('div');
    keyIcon.id = 'hud-key-icon';
    const keyBar = document.createElement('div');
    keyBar.id = 'hud-key-bar';
    this.keyFill.id = 'hud-key-fill';
    this.keyLabel.id = 'hud-key-label';
    keyBar.append(this.keyFill, this.keyLabel);
    this.keyBox.append(keyIcon, keyBar);
    this.prompt.id = 'hud-prompt';
    this.prompt.hidden = true;
    this.toast.id = 'hud-toast';
    this.toast.hidden = true;
    this.banner.id = 'hud-banner';
    this.banner.hidden = true;
    this.card.id = 'scorecard';
    this.card.hidden = true;
    this.gadget.id = 'hud-gadget';
    this.hazard.id = 'hud-hazard';
    this.hazard.hidden = true;
    this.fps.id = 'hud-fps';
    this.fps.hidden = true;
    this.setGadget(null);

    const hint = document.createElement('div');
    hint.id = 'hud-hint';
    hint.textContent =
      'WASD run  |  Shift sprint  |  Hold left mouse by your ball to hit  |  F bonk  |  Q gadget  |  Z/C orbit  |  Esc menu';
    this.root.append(
      this.strokes,
      this.keyBox,
      this.gadget,
      this.hazard,
      this.fps,
      this.toast,
      this.banner,
      this.prompt,
      this.meter,
      hint,
      this.card,
    );
    document.body.appendChild(this.root);
  }

  /** The one-slot gadget inventory: icon, name and the Q key hint (null = empty slot). */
  setGadget(g: GadgetType | null): void {
    if (g === this.gadgetShown) return;
    this.gadgetShown = g;
    this.gadget.classList.toggle('empty', g === null);
    const label = document.createElement('div');
    label.className = 'label';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = g ? GADGET_INFO[g].name : 'No gadget';
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = g ? GADGET_INFO[g].blurb : 'Walk into a ? crate on a side path';
    label.append(name, hint);
    const key = document.createElement('div');
    key.className = 'keycap';
    key.textContent = 'Q';
    const icon = document.createElement('div');
    icon.className = 'icon';
    if (g) icon.append(gadgetIcon(g));
    this.gadget.replaceChildren(icon, label, ...(g ? [key] : []));
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? '' : 'none';
  }

  /** Top bar: hole number and name, par, your strokes and (online) the hole timer. */
  setInfo(info: {
    hole: number;
    holes: number;
    name: string;
    par: number;
    strokes: number;
    clock?: string | null;
  }): void {
    const key = JSON.stringify(info);
    if (key === this.infoKey) return;
    this.infoKey = key;
    const chunk = (cls: string, text: string): HTMLElement => {
      const e = document.createElement('span');
      e.className = cls;
      e.textContent = text;
      return e;
    };
    this.strokes.replaceChildren(
      chunk('hole', `Hole ${info.hole}/${info.holes}`),
      chunk('name', info.name),
      chunk('par', `Par ${info.par}`),
      chunk('str', `Strokes ${info.strokes}`),
      ...(info.clock ? [chunk('clock', info.clock)] : []),
    );
  }

  /** Warning toast for a live hazard about to act (null hides it). */
  setHazard(text: string | null): void {
    this.hazard.hidden = text === null;
    if (text !== null && this.hazard.textContent !== text) this.hazard.textContent = text;
  }

  /** FPS counter (null hides it). */
  setFps(fps: number | null): void {
    this.fps.hidden = fps === null;
    if (fps !== null) this.fps.textContent = `${Math.round(fps)} FPS`;
  }

  /** `power` in 0..1, or null to hide the meter. */
  setPower(power: number | null): void {
    this.meter.hidden = power === null;
    if (power === null) return;
    this.meterFill.style.width = `${(power * 100).toFixed(1)}%`;
    this.meterText.textContent = `${Math.round(power * 100)}%`;
  }

  /** Wind-up key meter: `key` 0..1. Low keys pulse red; frozen shows a label instead of the value. */
  setKey(key: number, frozen: boolean): void {
    this.keyFill.style.width = `${(key * 100).toFixed(1)}%`;
    this.keyBox.classList.toggle('low', key < 0.25 && !frozen);
    this.keyBox.classList.toggle('frozen', frozen);
    this.keyLabel.textContent = frozen ? 'UNWOUND' : `${Math.round(key * 100)}%`;
  }

  /** One line of context help above the power meter (null hides it). */
  setPrompt(text: string | null): void {
    this.prompt.hidden = text === null;
    if (text !== null && this.prompt.textContent !== text) this.prompt.textContent = text;
  }

  showToast(text: string, ms = 2200): void {
    this.toast.textContent = text;
    this.toast.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (this.toast.hidden = true), ms);
  }

  /** Big centred banner; `sub` is a smaller second line. Pass null to hide. */
  setBanner(text: string | null, sub = ''): void {
    this.banner.hidden = text === null;
    if (text === null) return;
    this.banner.replaceChildren();
    const main = document.createElement('div');
    main.className = 'main';
    main.textContent = text;
    this.banner.append(main);
    if (sub) {
      const s = document.createElement('div');
      s.className = 'sub';
      s.textContent = sub;
      this.banner.append(s);
    }
  }

  /** End-of-course scorecard with a "Play again" button. Pass null to hide. */
  showScorecard(
    card: Scorecard | null,
    onPlayAgain: () => void = () => {},
    courseName = 'Kitchen Table',
  ): void {
    this.card.hidden = card === null;
    if (card === null) return;
    const title = document.createElement('h2');
    title.textContent = `${courseName} \u2013 Scorecard`;
    const table = document.createElement('table');
    const head = table.insertRow();
    for (const t of ['Hole', 'Par', 'Strokes', '+/-']) {
      const th = document.createElement('th');
      th.textContent = t;
      head.append(th);
    }
    const addRow = (cells: string[], cls = ''): void => {
      const tr = table.insertRow();
      if (cls) tr.className = cls;
      cells.forEach((c) => (tr.insertCell().textContent = c));
    };
    card.rows.forEach((r, i) =>
      addRow(
        [`${i + 1}. ${r.name}`, String(r.par), String(r.strokes), formatToPar(r.diff)],
        r.diff < 0 ? 'under' : r.diff > 0 ? 'over' : '',
      ),
    );
    addRow(
      ['Total', String(card.totalPar), String(card.totalStrokes), formatToPar(card.totalDiff)],
      'total',
    );
    const btn = document.createElement('button');
    btn.id = 'play-again';
    btn.textContent = 'Play again';
    btn.addEventListener('click', onPlayAgain);
    this.card.replaceChildren(title, table, btn);
  }
}
