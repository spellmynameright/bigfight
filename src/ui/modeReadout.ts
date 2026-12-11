import { el } from './dom';
import './modeReadout.css';

export type ModeReadoutItem = { label: string; value: string };

export class ModeReadout {
  private readonly root = el('div', 'bf-mode-readout', document.getElementById('ui') ?? undefined);
  private lastText = '';

  update(items: readonly ModeReadoutItem[]): void {
    const text = items.map(({ label, value }) => `${label} ${value}`).join(' · ');
    if (text === this.lastText) return;
    this.lastText = text;
    this.root.textContent = text;
  }

  dispose(): void {
    this.root.remove();
  }
}

export function formatFightTime(frames: number, roundUp = false): string {
  const seconds = roundUp ? Math.ceil(frames / 60) : Math.floor(frames / 60);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
