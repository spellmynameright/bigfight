import type { IInput } from '../contracts';
import { LESSON_CELEBRATION_FRAMES, LESSON_STEPS, type PracticeState } from '../match/practice';
import { el } from './dom';
import { keyCap } from './keyCaps';
import './coach.css';

const STEPS = [
  { text: 'Move left or right', action: 'move' },
  { text: 'Jump, then jump again!', action: 'jump' },
  { text: 'Hit the bag!', action: 'attack' },
  { text: 'Use your weapon!', action: 'weapon' },
  { text: 'Send the bag flying!', action: 'attack' },
] as const;

type Action = typeof STEPS[number]['action'];
const TOUCH: Record<Exclude<Action, 'move'>, string> = { jump: 'JUMP', attack: 'ATTACK', weapon: 'WEAPON' };
const KEYS: Record<Action, readonly string[]> = {
  move: ['A D', '← →'],
  jump: ['SPACE', 'W', '↑'],
  attack: ['LMB', 'J', 'Z'],
  weapon: ['RMB', 'E', 'K', 'X'],
};

export class Coach {
  private readonly root = el('section', 'bf-coach', document.getElementById('ui') ?? undefined);
  private readonly steps = el('div', 'bf-coach-steps', this.root);
  private readonly text = el('strong', 'bf-coach-text', this.root);
  private readonly control = el('div', 'bf-coach-controls', this.root);
  private readonly pips: HTMLSpanElement[];
  private readonly hints = document.querySelector<HTMLElement>('[data-hud-block="hints"], .bf-keyhints');
  private touched: HTMLElement | null = null;
  private shown = '';

  constructor(private readonly input: IInput) {
    this.root.setAttribute('aria-label', 'First lesson');
    this.text.setAttribute('role', 'status');
    this.steps.setAttribute('aria-hidden', 'true');
    this.pips = Array.from({ length: LESSON_STEPS }, () => el('span', '', this.steps));
  }

  update(state: PracticeState, frame: number, doubleJumpStarted: boolean): void {
    const index = state.lessonStep;
    const device = this.hints?.dataset.device ?? (this.input.isTouch ? 'touch' : 'keys');
    const elapsed = frame - state.lessonSince;
    const done = index === LESSON_STEPS;
    const celebrate = !done && index > 0 && elapsed < LESSON_CELEBRATION_FRAMES;
    const key = [index, device, celebrate, doubleJumpStarted].join('/');
    this.root.classList.toggle('bf-coach-reminder', !celebrate && !done && elapsed >= 8 * 60);
    if (key === this.shown) return;
    this.shown = key;

    this.root.classList.toggle('bf-coach-cheer', celebrate || done);
    this.steps.setAttribute('aria-label', `${index} of ${LESSON_STEPS} steps done`);
    for (const [i, pip] of this.pips.entries()) {
      pip.dataset.state = i < index ? 'done' : i === index ? 'now' : 'later';
    }
    const step = STEPS[index];
    this.text.textContent = done ? 'You did it!' : celebrate ? 'Nice!' :
      index === 1 && doubleJumpStarted ? 'Jump again!' : step!.text;
    this.control.replaceChildren();
    this.touched?.classList.remove('bf-coach-target');
    this.touched = null;
    if (!step || celebrate) return;
    if (device === 'touch') {
      this.showTouch(step.action);
      return;
    }
    if (device === 'keys') {
      for (const [i, group] of KEYS[step.action].entries()) {
        if (i) el('span', 'bf-coach-or', this.control).textContent = 'or';
        for (const key of group.split(' ')) keyCap(key, this.control);
      }
      return;
    }
    // The fight HUD already follows the last-used device, including gamepads.
    const hint = Array.from(this.hints?.children ?? []).find((chip) =>
      chip.lastElementChild?.textContent?.toLowerCase() === step.action);
    for (const cap of hint?.querySelectorAll('kbd') ?? []) this.control.appendChild(cap.cloneNode(true));
  }

  dispose(): void {
    this.touched?.classList.remove('bf-coach-target');
    this.root.remove();
  }

  private showTouch(action: Action): void {
    const touch = document.getElementById('touch');
    if (action === 'move') {
      const stick = el('span', 'bf-coach-stick', this.control);
      stick.setAttribute('aria-label', 'Move stick');
      stick.textContent = '‹ • ›';
      this.touched = touch?.querySelector<HTMLElement>('[data-touch-stick], .tc-stick') ?? null;
    } else {
      const matching = touch?.querySelector<HTMLElement>(`[data-touch-block="${action}"]`)
        ?? Array.from(touch?.querySelectorAll('button') ?? []).find((button) => button.textContent === ({ jump: 'JUMP', attack: 'ATK', weapon: 'WPN' })[action]);
      this.touched = matching ?? null;
      const glyph = el('span', `bf-coach-button bf-coach-${action}`, this.control);
      const icon = matching?.querySelector('svg');
      if (icon) glyph.appendChild(icon.cloneNode(true));
      glyph.append(matching?.textContent || TOUCH[action]);
    }
    this.touched?.classList.add('bf-coach-target');
  }
}
