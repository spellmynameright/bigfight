import { el } from './dom';
import type { ModeReadoutItem } from './modeReadout';
import './launchReadout.css';

export class LaunchReadout {
  private readonly root = el('div', 'bf-mode-readout-launch', document.getElementById('ui') ?? undefined);
  private lastText = '';

  update(items: readonly ModeReadoutItem[]): void {
    const text = items.map(({ label, value }) => `${label} ${value}`).join(' · ');
    if (text === this.lastText) return;
    this.lastText = text;
    this.root.replaceChildren();
    const [main, best] = items;
    if (!main) return;
    this.root.dataset.phase = main.value === 'Send it flying!' ? 'go' : best?.label === 'Best' ? 'result' : 'play';
    const primary = el('div', 'bf-launch-score', this.root);
    el('span', 'bf-launch-label', primary).textContent = main.label;
    el('strong', 'bf-launch-value', primary).textContent = main.value;
    if (best) {
      const record = el('div', 'bf-launch-best', this.root);
      el('span', 'bf-launch-label', record).textContent = best.label;
      el('strong', '', record).textContent = best.value;
    }
  }

  dispose(): void {
    this.root.remove();
  }
}
