import { h } from './dom.js';

export interface PauseActions {
  resume(): void;
  settings(): void;
  leave(): void;
  /** Extra line under the title (for example "The match keeps running"). */
  note?: string;
}

/** The Esc menu during a match or the tutorial: Resume, Settings, Leave. Keyboard: Esc toggles. */
export class PauseMenu {
  private readonly root = h('div', {
    id: 'pause',
    class: 'modal',
    hidden: true,
    role: 'dialog',
    'aria-label': 'Paused',
  });
  private confirming = false;

  constructor() {
    document.body.appendChild(this.root);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  show(a: PauseActions): void {
    this.confirming = false;
    this.render(a);
    this.root.hidden = false;
    (this.root.querySelector('#pause-resume') as HTMLElement | null)?.focus();
  }

  hide(): void {
    this.root.hidden = true;
  }

  private render(a: PauseActions): void {
    const leave = this.confirming
      ? h(
          'div',
          { class: 'row confirm' },
          h('span', { class: 'hint' }, 'Really leave?'),
          h('button', { id: 'pause-leave-yes', onclick: () => a.leave() }, 'Yes, leave'),
          h(
            'button',
            {
              onclick: () => {
                this.confirming = false;
                this.render(a);
              },
            },
            'Stay',
          ),
        )
      : h(
          'button',
          {
            id: 'pause-leave',
            class: 'alt',
            onclick: () => {
              this.confirming = true;
              this.render(a);
            },
          },
          'Leave',
        );
    this.root.replaceChildren(
      h(
        'div',
        { class: 'card' },
        h('h2', {}, 'Paused'),
        a.note ? h('p', { class: 'hint center' }, a.note) : null,
        h('button', { id: 'pause-resume', class: 'primary', onclick: () => a.resume() }, 'Resume'),
        h('button', { id: 'pause-settings', onclick: () => a.settings() }, 'Settings'),
        leave,
      ),
    );
  }
}
