import { motionReduced, type FxSettings } from '../render/fx/viewSettings';
import { el } from './dom';
import type { ModeReadoutItem } from './modeReadout';
import './launchReadout.css';

const lastThrows = new Map<string, number>();
const CALLS = ['ann_go', 'ann_1', 'ann_2', 'ann_3'] as const;
const CONFETTI = ['#ffe08c', '#74ebd1', '#fa8c9d', '#f6f1d0', '#65aaff'];

interface LaunchView {
  fighter: string;
  frame: number;
  seconds: number;
  damage: number;
  ready: boolean;
  launched: boolean;
  finished: boolean;
  distanceX10: number;
  bestX10: number;
  settings: FxSettings;
}

export class LaunchReadout {
  private readonly root = el('div', 'bf-mode-readout-launch', document.getElementById('ui') ?? undefined);
  private readonly score = el('div', 'bf-launch-score', this.root);
  private readonly label = el('span', 'bf-launch-label', this.score);
  private readonly value = el('strong', 'bf-launch-value', this.score);
  private readonly side = el('div', 'bf-launch-side', this.root);
  private readonly sideLabel = el('span', 'bf-launch-label', this.side);
  private readonly sideValue = el('strong', 'bf-launch-side-value', this.side);
  private readonly meter = el('div', 'bf-launch-meter', this.side);
  private readonly fill = el('i', '', this.meter);
  private readonly confetti = el('div', 'bf-launch-confetti', this.root);
  private presented = false;
  private passed = false;
  private result = false;
  private last: number | undefined;
  private called = 4;
  private previousFrame = -1;

  constructor() {
    this.meter.setAttribute('aria-hidden', 'true');
    this.confetti.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 24; i++) {
      const fleck = el('i', '', this.confetti);
      const sign = i % 2 === 0 ? -1 : 1;
      fleck.style.setProperty('--paper', CONFETTI[i % CONFETTI.length]!);
      fleck.style.setProperty('--dx', `${sign * (42 + (i * 43) % 158)}px`);
      fleck.style.setProperty('--dy', `${(i * 47) % 142 - 26}px`);
      fleck.style.setProperty('--spin', `${sign * (110 + i * 22)}deg`);
      fleck.style.setProperty('--wait', `${(i % 7) * 24}ms`);
    }
  }

  /** The fight can paint its opening card before the first practice frame. */
  update(items: readonly ModeReadoutItem[]): void {
    if (this.presented || !items[0]) return;
    this.root.dataset.phase = 'wind';
    this.label.textContent = items[0].label;
    this.value.textContent = items[0].value;
    this.sideLabel.textContent = 'BAG POWER';
    this.sideValue.textContent = items[1]?.value ?? '0%';
  }

  present(view: LaunchView): { crossed: boolean; calm: boolean; last: number | undefined; call: typeof CALLS[number] | undefined } {
    if (!this.presented) this.last = lastThrows.get(view.fighter);
    this.presented = true;
    if (view.frame < this.previousFrame) {
      this.passed = false;
      this.called = view.seconds;
    }
    this.previousFrame = view.frame;
    const newBest = view.distanceX10 > view.bestX10;
    const crossed = !view.finished && view.launched && view.bestX10 > 0 && newBest && !this.passed;
    if (crossed) this.passed = true;
    if (view.finished && !this.result) lastThrows.set(view.fighter, view.distanceX10);
    this.result = view.finished;
    const phase = view.finished ? 'result' : view.launched ? 'flight'
      : view.seconds <= 0 ? 'go' : view.seconds <= 3 && view.ready ? 'count' : 'wind';
    if (this.root.dataset.phase !== phase) this.root.dataset.phase = phase;
    const calm = !view.settings.flashes || motionReduced(view.settings);
    this.root.toggleAttribute('data-calm', calm);
    this.root.toggleAttribute('data-passed', this.passed);
    this.root.toggleAttribute('data-record', view.finished && newBest);
    this.side.hidden = phase === 'flight';
    this.meter.hidden = phase === 'result' || phase === 'flight';
    const flying = phase === 'flight' || phase === 'result';
    const label = phase === 'result' ? (newBest ? 'NEW BEST!' : 'DISTANCE')
      : phase === 'flight' ? (this.passed ? 'PAST YOUR BEST!' : 'DISTANCE')
        : phase === 'go' ? 'HIT IT NOW!' : view.ready ? 'HIT THE BAG!' : 'GET READY!';
    const value = flying ? (view.distanceX10 / 10).toFixed(1)
      : phase === 'go' ? 'GO BIG!' : phase === 'count' ? String(view.seconds) : `0:${String(view.seconds).padStart(2, '0')}`;
    if (this.label.textContent !== label) this.label.textContent = label;
    if (this.value.textContent !== value) this.value.textContent = value;
    let call: typeof CALLS[number] | undefined;
    if (view.ready && view.seconds < this.called) {
      this.called = view.seconds;
      call = CALLS[view.seconds];
    }
    if (phase === 'result') {
      const best = (Math.max(view.distanceX10, view.bestX10) / 10).toFixed(1);
      if (this.sideLabel.textContent !== 'BEST') this.sideLabel.textContent = 'BEST';
      if (this.sideValue.textContent !== best) this.sideValue.textContent = best;
    } else if (!flying) {
      const damage = `${Math.floor(view.damage)}%`;
      if (this.sideValue.textContent !== damage) {
        this.sideLabel.textContent = 'BAG POWER';
        this.sideValue.textContent = damage;
        this.fill.style.width = `${Math.min(100, view.damage * .69)}%`;
      }
    }
    return { crossed, calm, last: this.last, call };
  }

  dispose(): void {
    this.root.remove();
  }
}
