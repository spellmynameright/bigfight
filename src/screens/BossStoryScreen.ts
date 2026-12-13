import { MathUtils } from 'three';
import { BossClearScreen } from './BossClearScreen';
import { bossArrival } from '../ui/bossArrival';
import { events } from '../core/events';
import { characterById } from '../data/characters';
import { bossById } from '../data/enemies';
import { LEVELS } from '../data/levels';
import { stageById } from '../data/stages';
import type { Game } from '../Game';
import type { BossVictory } from '../match/bossVictory';
import { bossStories, panelAt, type Shot } from '../ui/bossStories';
import { MemoryStage } from '../ui/bossMemories';
import { BossStoryStage } from '../ui/bossStoryStage';
import { el } from '../ui/dom';
import { menuButton, menuRoot, calmMotion } from '../ui/menuKit';
import type { Screen } from './Screen';
import '../ui/bossStory.css';

function illustrated(shot?: Shot) {
  return shot === 'then' || shot === 'now';
}

export function afterRunBoss(game: Game, victory: BossVictory | undefined, next: () => void) {
  if (!victory) return next();
  game.screens.replace(new BossStoryScreen(victory, () => {
    game.screens.replace(new BossClearScreen(bossArrival(victory.bossId), next));
  }));
}

/** Only a settled victory enters here. Leaving for another screen cancels the continuation. */
export class BossStoryScreen implements Screen {
  private root!: HTMLElement;
  private stage!: BossStoryStage;
  private memory!: MemoryStage;
  private speaker!: HTMLElement;
  private line!: HTMLElement;
  private advance!: HTMLButtonElement;
  private calm = false;
  private time = 0;
  private shotAge = 0;
  private index = -1;
  private closed = false;

  constructor(
    readonly cast: BossVictory,
    private readonly done: () => void,
  ) {}

  enter(game: Game) {
    const { bossId, characterId } = this.cast;
    const story = bossStories[bossId];
    const level = LEVELS.find(l => l.bossId === bossId)!;
    game.input.setGameplayControlsActive(false);
    this.calm = calmMotion(game);
    const root = (this.root = menuRoot(game, 'bf-encore', stageById(level.stageId).theme, level.id));
    root.dataset.boss = bossId;
    root.dataset.hero = characterId;
    root.style.setProperty('--accent', story.accent);
    el('div', 'bf-encore-floor', root);
    const host = el('div', 'bf-encore-stage', root);
    host.setAttribute('aria-hidden', 'true');
    this.stage = new BossStoryStage(host, this.cast, this.calm);
    this.memory = new MemoryStage(root, bossId);
    const head = el('header', 'bf-encore-head', root);
    el('h1', '', head).textContent = story.title;
    const controls = el('div', 'bf-encore-controls', head);
    const replay = menuButton('', () => this.start(), { iconName: 'again', parent: controls });
    replay.setAttribute('aria-label', 'Replay story');
    this.advance = menuButton(
      'NEXT',
      () => {
        if (this.index === story.lines.length - 1) this.finish();
        else this.seek(story.lines[this.index + 1]![0], 0);
      },
      { tone: 'go', parent: controls },
    );
    this.advance.dataset.menuFirst = '';
    menuButton('SKIP', () => this.finish(), { parent: controls }).dataset.back = '';
    const caption = el('div', 'bf-encore-caption', root);
    caption.setAttribute('role', 'status');
    caption.setAttribute('aria-atomic', 'true');
    this.speaker = el('strong', '', caption);
    this.line = el('p', '', caption);
    this.start();
    this.advance.focus({ preventScroll: true });
    this.render();
  }

  private start() {
    this.index = -1;
    this.seek(0, 0);
  }

  private seek(time: number, dt: number) {
    if (this.closed) return;
    const { bossId, characterId } = this.cast;
    const story = bossStories[bossId];
    // Only play cues crossed during playback. A tap jumps straight to the new panel.
    if (dt > 0) {
      for (const [at, cue] of story.sounds) {
        if (this.time < at && at <= time) events.emit('storyCue', { cue });
      }
    }
    this.time = time;
    const i = panelAt(story, time);
    const [start, speaker, line, shot] = story.lines[i]!;
    const end = story.lines[i + 1]?.[0] ?? story.seconds;
    if (this.index !== i) {
      this.index = i;
      this.root.dataset.shot = shot;
      this.line.parentElement!.hidden = !line;
      this.root.dataset.speaker = speaker;
      this.speaker.textContent =
        speaker === 'hero'
          ? characterById(characterId).name
          : speaker === 'boss'
            ? bossById(bossId).name
            : story.guest!.name;
      this.line.textContent = line;
      this.advance.querySelector('.bf-btn-label')!.textContent = i === story.lines.length - 1 ? 'DONE' : 'NEXT';
    }
    if (!dt && (!this.calm || !time)) events.emit('characterIntro', { id: bossId, offset: time });
    const frame = this.calm ? start + (end - start) * 0.62 : time;
    this.shotAge = frame - start;
    this.stage.pose(frame, dt, speaker);
    this.root.style.setProperty('--progress', String(this.calm ? (i + 1) / story.lines.length : time / story.seconds));
    if (!this.calm) {
      const edge = Math.min(time, story.seconds - time);
      this.root.style.setProperty('--curtain', String(1 - MathUtils.smoothstep(edge, 0, 0.32)));
    }
    this.root.style.setProperty('--dawn', String(Math.max(0, Math.min(1, (frame - story.payoff + 6) / 8))));
  }

  update(_game: Game, dt: number) {
    if (this.calm || this.closed || dt <= 0) return;
    if (this.time + dt >= bossStories[this.cast.bossId].seconds - 1e-8) this.finish();
    else this.seek(this.time + dt, dt);
  }

  render() {
    const { lines } = bossStories[this.cast.bossId];
    const shot = lines[this.index]![3];
    // The illustration covers the entire cut. Let its first and last frames
    // overlap the live stage without stealing time from the animated story.
    const next = lines[this.index + 1];
    const previous = lines[this.index - 1];
    const duration = 0.46;
    const remaining = next ? next[0] - this.time : Infinity;
    let opacity = 1;
    if (this.calm || illustrated(shot)) {
      this.memory.draw(shot, this.shotAge, this.calm);
      if (!this.calm) opacity = MathUtils.smoothstep(Math.min(this.shotAge, remaining), 0, 0.1);
    } else {
      const entering = next && illustrated(next[3]) && remaining < duration;
      const leaving = previous && illustrated(previous[3]) && this.shotAge < duration;
      if (entering || leaving) {
        const edge = entering ? remaining : this.shotAge;
        const art = entering ? next : previous!;
        const age = entering ? 0 : lines[this.index]![0] - art[0];
        const reveal = 1 - MathUtils.smoothstep(edge, 0, duration);
        this.memory.draw(art[3], age, false, reveal);
        // Clear the outgoing speaker before the illustration covers the cast.
        opacity = 1 - MathUtils.smoothstep(reveal, 0.08, 0.46);
      } else {
        this.memory.draw(shot, this.shotAge, false);
      }
    }
    this.line.parentElement!.style.opacity = String(opacity);
    this.stage.render();
  }

  private finish() {
    if (this.closed) return;
    this.closed = true;
    this.done();
  }

  exit() {
    this.closed = true;
    events.emit('characterIntro', { id: null });
    this.stage.dispose();
    this.root.remove();
  }
}
