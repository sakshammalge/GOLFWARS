import { audio } from '../audio/audio.js';
import { settings } from '../settings.js';
import { h } from './dom.js';

/**
 * Modal settings panel: volumes and mute, mouse sensitivity, invert orbit, show FPS, reduced
 * camera shake. Changes apply and persist at once. Usable with mouse and keyboard (Esc closes).
 */
export class SettingsPanel {
  private readonly root = h('div', {
    id: 'settings',
    class: 'modal',
    hidden: true,
    role: 'dialog',
    'aria-label': 'Settings',
  });
  private onClose: () => void = () => {};

  constructor() {
    document.body.appendChild(this.root);
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'Escape' && !this.root.hidden) {
          e.stopPropagation();
          this.close();
        }
      },
      true,
    );
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  show(onClose: () => void = () => {}): void {
    this.onClose = onClose;
    this.build();
    this.root.hidden = false;
    (this.root.querySelector('input') as HTMLElement | null)?.focus();
  }

  close(): void {
    this.root.hidden = true;
    this.onClose();
  }

  private slider(
    label: string,
    key: 'master' | 'music' | 'sfx' | 'mouseSens',
    min: number,
    max: number,
    step: number,
    id: string,
  ): HTMLElement {
    const value = settings.get()[key];
    const out = h('span', { class: 'val' }, fmt(key, value));
    const input = h('input', { type: 'range', id, min, max, step, value, 'aria-label': label });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      settings.set({ [key]: v });
      out.textContent = fmt(key, v);
      if (key === 'sfx') audio.play('click');
    });
    return h('label', { class: 'set-row' }, h('span', { class: 'name' }, label), input, out);
  }

  private check(
    label: string,
    key: 'muted' | 'invertOrbit' | 'showFps' | 'reducedShake',
    id: string,
  ): HTMLElement {
    const input = h('input', { type: 'checkbox', id, checked: settings.get()[key] });
    input.addEventListener('change', () => settings.set({ [key]: input.checked }));
    return h('label', { class: 'set-row check' }, input, h('span', { class: 'name' }, label));
  }

  private build(): void {
    this.root.replaceChildren(
      h(
        'div',
        { class: 'card settings-card' },
        h('h2', {}, 'Settings'),
        h(
          'div',
          { class: 'set-group' },
          h('h3', {}, 'Sound'),
          this.check('Mute everything', 'muted', 'set-mute'),
          this.slider('Master volume', 'master', 0, 1, 0.05, 'set-master'),
          this.slider('Music volume', 'music', 0, 1, 0.05, 'set-music'),
          this.slider('Effects volume', 'sfx', 0, 1, 0.05, 'set-sfx'),
        ),
        h(
          'div',
          { class: 'set-group' },
          h('h3', {}, 'Controls and display'),
          this.slider('Mouse sensitivity', 'mouseSens', 0.3, 2.5, 0.1, 'set-sens'),
          this.check('Invert camera orbit', 'invertOrbit', 'set-invert'),
          this.check('Show FPS', 'showFps', 'set-fps'),
          this.check('Reduced camera shake', 'reducedShake', 'set-shake'),
        ),
        h(
          'button',
          { class: 'primary', id: 'settings-close', onclick: () => this.close() },
          'Done',
        ),
      ),
    );
  }
}

function fmt(key: string, v: number): string {
  return key === 'mouseSens' ? `${v.toFixed(1)}x` : `${Math.round(v * 100)}%`;
}
