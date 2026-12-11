import type { Game } from './Game';
import { LEVELS, levelById } from './data/levels';
import { applyFight } from './progress/apply';
import { startOnlineFlow } from './flowOnline';
import { CharacterSelectScreen } from './screens/CharacterSelectScreen';
import { ControlsScreen } from './screens/ControlsScreen';
import { GameplayScreen, type LevelEndResult } from './screens/GameplayScreen';
import { LevelMapScreen } from './screens/LevelMapScreen';
import { MarketScreen } from './screens/MarketScreen';
import { ModeSelectScreen } from './screens/ModeSelectScreen';
import { PauseOverlay } from './screens/PauseOverlay';
import { ReplayLabScreen } from './screens/ReplayLabScreen';
import { ResultsScreen } from './screens/ResultsScreen';
import { registerModeRoute } from './ui/modeRoutes';
import { SettingsScreen } from './screens/SettingsScreen';
import { TitleScreen } from './screens/TitleScreen';
import { WeaponSelectScreen } from './screens/WeaponSelectScreen';
import { preloadStage, stageDecoded } from './stages/plates';

/**
 * Screen navigation in one place. Every screen gets callbacks from here, so
 * screens stay decoupled and the campaign loop reads top-to-bottom:
 * title → map → character → weapon → fight → results → (market) → map …
 */

export function goTitle(game: Game): void {
  // Tap through the title, THEN pick how you want to fight (Ryder's flow) —
  // the title itself stays clean, no floating buttons.
  game.screens.replace(new TitleScreen(() => goModeSelect(game)));
}

// The hub draws a card only for a mode with a route here.
registerModeRoute('campaign', (game) => goLevelMap(game));
registerModeRoute('online', (game) => startOnlineFlow(game, () => goModeSelect(game)));

export function goModeSelect(game: Game): void {
  game.screens.replace(
    new ModeSelectScreen({
      onBack: () => goTitle(game),
      onMarket: () => game.screens.replace(new MarketScreen(() => goModeSelect(game))),
      onSettings: () =>
        game.screens.push(
          new SettingsScreen(
            () => game.screens.pop(),
            // After a load or a reset the hub below shows the old save: rebuild it.
            () => goModeSelect(game),
          ),
        ),
    }),
  );
}

/** `?replaylab` dev tool — sim-determinism harness (see ReplayLabScreen). */
export function goReplayLab(game: Game): void {
  game.screens.replace(new ReplayLabScreen());
}

export function goLevelMap(game: Game): void {
  game.screens.replace(
    new LevelMapScreen({
      onPickLevel: (levelId) => goCharacterSelect(game, levelId),
      onBack: () => goModeSelect(game),
    }),
  );
}

export function goCharacterSelect(game: Game, levelId: number, characterId?: string): void {
  // The backdrop decodes while fighter and weapon are picked. A failed load
  // only leaves the painted stand-in, so it is not an error here.
  void preloadStage(levelById(levelId).stageId).catch(() => undefined);
  game.screens.replace(
    new CharacterSelectScreen({
      onPick: (picked) => goWeaponSelect(game, levelId, picked),
      onBack: () => goLevelMap(game),
    }, { levelId, characterId }),
  );
}

export function goWeaponSelect(game: Game, levelId: number, characterId: string): void {
  game.screens.replace(
    new WeaponSelectScreen({
      onPick: (weaponId) => startLevel(game, levelId, characterId, weaponId),
      onBack: () => goCharacterSelect(game, levelId, characterId),
    }, { levelId, characterId }),
  );
}

/** Longest a fight start waits on its backdrop; after that the painted stand-in shows until it arrives. */
const BACKDROP_WAIT_MS = 1500;

/** Opens a fight once its backdrop is decoded, so the first frame already shows it. */
export function startLevel(
  game: Game,
  levelId: number,
  characterId: string,
  weaponId: string,
): void {
  const stageId = levelById(levelId).stageId;
  if (stageDecoded(stageId)) {
    openLevel(game, levelId, characterId, weaponId);
    return;
  }
  const from = game.screens.top;
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, BACKDROP_WAIT_MS));
  void Promise.race([preloadStage(stageId).catch(() => undefined), timeout]).then(() => {
    // Leaving the screen meanwhile (Back, or a second press) cancels this start.
    if (game.screens.top === from) openLevel(game, levelId, characterId, weaponId);
  });
}

function openLevel(
  game: Game,
  levelId: number,
  characterId: string,
  weaponId: string,
): void {
  game.screens.replace(
    new GameplayScreen({
      levelId,
      characterId,
      weaponId,
      onLevelEnd: (result) => handleLevelEnd(game, result, characterId, weaponId),
      onPause: () =>
        game.screens.push(
          new PauseOverlay({
            onRestart: () => startLevel(game, levelId, characterId, weaponId),
            onQuit: () => goLevelMap(game),
          }),
        ),
    }),
  );
  // Desktop first fight: nothing on screen says which keys do what, so the
  // HOW TO PLAY page opens once on top (phones get labelled touch buttons).
  if (!game.input.isTouch && !game.save.settings.controlsSeen) {
    game.save.settings.controlsSeen = true;
    game.persist();
    game.screens.push(new ControlsScreen());
  }
}

function handleLevelEnd(
  game: Game,
  result: LevelEndResult,
  characterId: string,
  weaponId: string,
): void {
  const save = game.save;

  // Loot is kept win or lose (Ryder's rule: losing still makes progress).
  // The fight's own counts decide the stars: stocks lost and the clock.
  const mine = result.stats.slots[0];
  const payouts = applyFight(save, {
    mode: 'campaign',
    characterId,
    won: result.won,
    levelId: result.levelId,
    gold: result.goldEarned,
    materials: result.materialsEarned,
    stats: {
      frames: result.stats.frames,
      bossKos: result.stats.bossDefeated ? 1 : 0,
      ...(mine ?? {}),
    },
  });
  game.persist();

  // The results screen plays what the fight paid, beat by beat, with its own sounds.
  const won = result.won;
  const hasNext = won && result.levelId < LEVELS.length;
  game.screens.replace(
    new ResultsScreen({
      header: { won, characterId, mode: 'campaign', levelId: result.levelId },
      payouts,
      onNext: hasNext ? () => goCharacterSelect(game, result.levelId + 1, characterId) : undefined,
      onRetry: () => startLevel(game, result.levelId, characterId, weaponId),
      onMap: () => goLevelMap(game),
      onMarket: () => game.screens.replace(new MarketScreen(() => goLevelMap(game))),
    }),
  );
}
