import { namedAnnouncement } from '../audio/announcer';
import { events } from '../core/events';
import { pick, rand } from '../core/math';
import { CHARACTERS, characterById } from '../data/characters';
import { levelById } from '../data/levels';
import { stageById } from '../data/stages';
import type { CharacterDef, StageTheme } from '../data/types';
import type { Game } from '../Game';
import { masteryLevel } from '../progress/mastery';
import { isCharacterUnlocked, unlockedCharacters } from '../progression';
import { characterCssColor } from '../ui/cardColors';
import { el } from '../ui/dom';
import { calmMotion, menuButton, menuRoot, topBar } from '../ui/menuKit';
import { MenuStage } from '../ui/menuStage';
import { characterPortrait } from '../ui/portraits';
import { buildRosterGrid, type RosterGrid, type RosterSlot } from '../ui/rosterGrid';
import { fighterStats, HERO_POSE, masteryMeter, selectLayout, statRows } from '../ui/selectKit';
import type { Screen } from './Screen';

/** The roster board is built for the game we're growing into. */
export const ROSTER_CAPACITY = 20;

/** The painted stage a select screen stands on: the level's own, or the rooftop. */
export function selectTheme(levelId: number | undefined): StageTheme {
  if (levelId === undefined) return 'rooftop';
  return stageById(levelById(levelId).stageId).theme;
}

/**
 * Character select: the family's 20-slot roster board, large, with the
 * chosen fighter standing beside it in 3D on the level's painted stage.
 * Locked fighters are dark silhouettes with a ?, empty slots are ? tiles
 * waiting for future fighters.
 */
export class CharacterSelectScreen implements Screen {
  private root: HTMLElement | null = null;
  private grid: RosterGrid | null = null;
  private info: HTMLElement | null = null;
  private stage: MenuStage | null = null;
  private selectedId = 'volt';
  private game: Game | null = null;

  constructor(
    private readonly callbacks: {
      onPick: (characterId: string) => void;
      onBack: (selectedId: string) => void;
      onResults?: (selectedId: string) => void;
    },
    /** The level being fought, for its stage; the fighter to start on, when coming back. */
    private readonly context: { levelId?: number; characterId?: string; theme?: StageTheme; viewFighter?: boolean } = {},
  ) {}

  enter(game: Game): void {
    this.game = game;
    game.input.setGameplayControlsActive(false);
    if (this.context.characterId) this.selectedId = this.context.characterId;
    if (!isCharacterUnlocked(characterById(this.selectedId), game.save)) {
      this.selectedId = unlockedCharacters(game.save)[0]!.id;
    }
    this.root = menuRoot(game, 'bf-select-screen bf-fighter-screen', this.context.theme ?? selectTheme(this.context.levelId));
    const { right } = topBar(this.root, { title: this.context.viewFighter ? 'FIGHTERS' : 'PICK YOUR FIGHTER', onBack: () => this.callbacks.onBack(this.selectedId) });

    const layout = selectLayout(this.root);
    this.info = layout.info;
    this.stage = new MenuStage(layout.stageHost, { calm: calmMotion(game), span: 2.3, drawsPast: true });

    this.grid = buildRosterGrid(layout.board, {
      slots: CHARACTERS.map((def) => this.slotFor(def, game)),
      capacity: ROSTER_CAPACITY,
      columns: 5,
      soon: 'MORE FIGHTERS COMING!',
      selectedId: this.selectedId,
      onSelect: (id) => this.select(id, true),
    });

    menuButton('RANDOM', () => {
      this.select(pick(rand, unlockedCharacters(game.save)).id, true);
    }, { tone: 'sun', size: 'lg', iconName: 'dice', parent: layout.actions, className: 'bf-select-random' });
    menuButton(this.context.viewFighter ? 'SEE FIGHTER ▶' : 'PICK WEAPON ▶', () => {
      events.emit('ui', { kind: 'confirm' });
      const call = namedAnnouncement(this.selectedId);
      if (call && !this.context.viewFighter) events.emit('announce', { id: call });
      this.callbacks.onPick(this.selectedId);
    }, { tone: 'go', size: 'xl', parent: layout.actions, className: 'bf-select-go' });

    const review = this.callbacks.onResults;
    if (review) {
      menuButton('RESULTS', () => {
        events.emit('ui', { kind: 'confirm' });
        review(this.selectedId);
      }, { tone: 'sky', size: 'md', iconName: 'trophy', parent: right });
    } else {
      el('p', 'bf-pages-roster-note bf-roster-note', right).textContent = 'Unlock fighters by winning levels or visiting the Market.';
    }
    this.select(this.selectedId, false);
  }

  private slotFor(def: CharacterDef, game: Game): RosterSlot {
    const locked = !isCharacterUnlocked(def, game.save);
    const level = masteryLevel(game.save.mastery[def.id] ?? 0);
    return {
      id: def.id,
      name: def.name,
      portrait: () => characterPortrait(def.id, game.save.skins[def.id]),
      color: characterCssColor(def),
      locked,
      lockHint: def.unlock.type === 'level' ? `Beat level ${def.unlock.level}` : 'Unlock it in the Market',
      badge: level > 1 ? String(level) : undefined,
    };
  }

  private select(id: string, sfx: boolean): void {
    if (!this.game || !this.info) return;
    this.selectedId = id;
    if (sfx) events.emit('ui', { kind: 'card' });
    this.grid?.setSelected(id);
    const def = characterById(id);
    this.root?.style.setProperty('--hero', characterCssColor(def));
    this.stage?.fighter(id, { ...HERO_POSE, skin: this.game.save.skins[id] });

    this.info.replaceChildren();
    this.info.classList.remove('bf-card-swap');
    void this.info.offsetWidth; // restart the swap animation
    this.info.classList.add('bf-card-swap');
    el('h2', 'bf-hero-name', this.info).textContent = def.name.toUpperCase();
    el('p', 'bf-hero-line', this.info).textContent = def.tagline;
    statRows(this.info, fighterStats(def));
    masteryMeter(this.info, this.game.save.mastery[id] ?? 0);
  }

  exit(): void {
    this.stage?.dispose();
    this.stage = null;
    this.root?.remove();
    this.root = null;
    this.grid = null;
    this.info = null;
    this.game = null;
  }

  update(_game: Game, dt: number): void {
    this.stage?.update(dt);
  }

  render(): void {
    this.stage?.render();
  }
}
