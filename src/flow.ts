import type { Game } from './Game';
import { levelById } from './data/levels';
import { MODES } from './data/modes';
import { LAUNCHPAD, stageById } from './data/stages';
import { bossArrival } from './ui/bossArrival';
import { afterRunBoss, BossStoryScreen } from './screens/BossStoryScreen';
import { bankOutcome, startBossRush, startEndless, startLaunch, startLesson, startQuick, startRoad, startWild,
  type ModeHooks, type ModeRequest } from './flowModes';
import { FighterPageScreen } from './screens/FighterPageScreen';
import { LegBreakScreen } from './screens/LegBreakScreen';
import { LessonOfferScreen } from './screens/LessonOfferScreen';
import { ModeSetupScreen, ROAD_DIFFICULTY, warmSetupFighter, type SetupPicks } from './screens/ModeSetupScreen';
import { TrophyBoardScreen } from './screens/TrophyBoardScreen';
import { el } from './ui/dom';
import { rememberHero } from './ui/heroMemory';
import { HUB_MODES } from './ui/hubModes';
import { keepLastFrame } from './ui/lastFrame';
import { modeAccess, modeResultsHeader, wildChoices, type OfflineMode } from './ui/modePages';
import { isCampaignLevelOpen, isModeUnlocked } from './progression';
import { applyFight } from './progress/apply';
import { startOnlineFlow } from './flowOnline';
import { takeCoopResultsReload } from './screens/online/CoopResultsScreen';
import { CharacterSelectScreen } from './screens/CharacterSelectScreen';
import { ControlsScreen } from './screens/ControlsScreen';
import { GameplayScreen, type LevelEndResult } from './screens/GameplayScreen';
import { LevelMapScreen, type MapArrival } from './screens/LevelMapScreen';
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
  if (!game.screens.top && takeCoopResultsReload()) return goOnline(game);
  // Tap through the title, THEN pick how you want to fight (Ryder's flow) —
  // the title itself stays clean, no floating buttons.
  game.screens.replace(new TitleScreen(() => game.save.lessonDone ? goModeSelect(game) : goLessonOffer(game)));
  warmSetupFighter(game.save);
}

function goOnline(game: Game): void {
  startOnlineFlow(game, () => goModeSelect(game));
}

// The hub draws a card only for a mode with a route here.
registerModeRoute('campaign', (game) => goLevelMap(game));
registerModeRoute('online', goOnline);
for (const id of Object.keys(MODES) as (keyof typeof MODES)[]) {
  if (id !== 'campaign' && id !== 'online') registerModeRoute(id, (game) => openModeSetup(game, id));
}

function goFighterBoard(game: Game, characterId?: string): void {
  game.screens.replace(new CharacterSelectScreen({
    onPick: (id) => game.screens.replace(new FighterPageScreen(id, () => goFighterBoard(game, id))),
    onBack: () => goModeSelect(game),
  }, { characterId, viewFighter: true }));
}

export function goLessonOffer(game: Game): void {
  game.screens.replace(new LessonOfferScreen(
    () => playLesson(game),
    () => {
      game.save.lessonDone = true;
      game.persist();
      goModeSelect(game);
    },
    () => goTitle(game),
  ));
}

/** Guard the preload while the player is still on the screen that asked for it. */
const starting = new WeakSet<object>();

function startFromMenu(game: Game, open: () => Promise<void>, onError: (from: object) => void): void {
  const from = game.screens.top;
  if (!from || starting.has(from)) return;
  starting.add(from);
  void open().catch(() => {
    onError(from);
  }).finally(() => starting.delete(from));
}

function loadout(game: Game, characterId: string, weaponId: string): ModeRequest {
  rememberHero(characterId, weaponId);
  return {
    characterId, weaponId, skin: game.save.skins[characterId],
    access: modeAccess(game.save),
    seed: Math.floor(Math.random() * 0x100000000),
  };
}

function playLesson(game: Game): void {
  const access = modeAccess(game.save);
  const characterId = access.unlockedFighterIds[0]!;
  const weaponId = 'rustyPistol';
  startFromMenu(game, () => startLesson(game, loadout(game, characterId, weaponId), {
    onFinish: (outcome) => {
      bankOutcome(game, outcome);
      goModeSelect(game);
    },
    onPause: () => game.screens.push(new PauseOverlay({ onQuit: () => goModeSelect(game) })),
  }), (from) => { if (game.screens.top === from) showLoadError(); });
}

function showLoadError(): void {
  const root = document.getElementById('ui')?.lastElementChild as HTMLElement | undefined;
  if (!root || root.querySelector('.bf-page-load-error')) return;
  const message = el('p', 'bf-page-load-error', root);
  message.setAttribute('role', 'alert');
  message.textContent = 'The stage did not load. Try again.';
}

/** One set of picks follows the player through Back, fighter and weapon. */
export function openModeSetup(game: Game, mode: OfflineMode): void {
  if (!isModeUnlocked(mode, game.save)) return;
  const picks: SetupPicks = { stageId: 'rooftop', cpu: 4, stocks: 3, wildId: 'moonJump' };
  const hub = () => goModeSelect(game);
  const theme = () => {
    if (mode === 'launch') return LAUNCHPAD.theme;
    if (mode === 'quick' || mode === 'endless') return stageById(picks.stageId).theme;
    if (mode === 'wild') return stageById(wildChoices(game.save).find(({ fight }) => fight.id === picks.wildId)!.fight.stageId).theme;
    return HUB_MODES.find(({ id }) => id === mode)!.theme;
  };
  const setup = () => game.screens.replace(new ModeSetupScreen(mode, picks, fighter, hub));
  const fighter = () => game.screens.replace(new CharacterSelectScreen({
    onPick: (id) => {
      picks.characterId = id;
      weapon();
    },
    onBack: (id) => {
      picks.characterId = id;
      setup();
    },
  }, { characterId: picks.characterId, theme: theme() }));
  const weapon = () => game.screens.replace(new WeaponSelectScreen({
    onBack: (id) => {
      picks.weaponId = id ?? undefined;
      fighter();
    },
    onPick: (id) => {
      picks.weaponId = id;
      playMode(game, mode, picks, loadout(game, picks.characterId!, id), setup);
    },
  }, { characterId: picks.characterId, weaponId: picks.weaponId, theme: theme() }));
  setup();
}

function playMode(game: Game, mode: OfflineMode, picks: SetupPicks, request: ModeRequest, setup: () => void): void {
  const hub = () => goModeSelect(game);
  const retry = () => playMode(game, mode, picks, request, setup);
  let paid = false;
  let breakScreen: LegBreakScreen | undefined;
  const hooks: ModeHooks = {
    onPause: () => game.screens.push(new PauseOverlay({ onQuit: hub })),
    betweenLegs: (info, proceed) => {
      const next = new LegBreakScreen(info, proceed, hub);
      breakScreen = next;
      afterRunBoss(game, info.previous.victory, () => game.screens.replace(next));
    },
    onFinish: (outcome) => {
      if (paid) return;
      paid = true;
      const oldQuickBest = game.save.records.quickBest;
      const payouts = bankOutcome(game, outcome);
      // The results wipe the fight's last picture away: keep it before the fight leaves.
      if (!outcome.victory) keepLastFrame(game);
      afterRunBoss(game, outcome.victory, () => game.screens.replace(new ResultsScreen({
        header: modeResultsHeader(mode, outcome, { records: game.save.records, payouts, oldQuickBest }),
        payouts,
        outcome,
        onRetry: retry,
        onMap: hub,
        onMarket: () => game.screens.replace(new MarketScreen(hub)),
      })));
    },
  };
  const start = () => {
    switch (mode) {
      case 'quick': return startQuick(game, { ...request, stageId: picks.stageId, stocks: picks.stocks, crates: true, opponents: [picks.cpu] }, hooks);
      case 'road': return startRoad(game, { ...request, difficulty: ROAD_DIFFICULTY }, hooks);
      case 'endless': return startEndless(game, { ...request, stageId: picks.stageId }, hooks);
      case 'bossRush': return startBossRush(game, request, hooks);
      case 'launch': return startLaunch(game, request, hooks);
      case 'wild': return startWild(game, { ...request, wildId: picks.wildId }, hooks);
    }
  };
  startFromMenu(game, start, (from) => {
    const current = game.screens.top;
    if (current === breakScreen) setup();
    if (current === from || current === breakScreen) showLoadError();
  });
}

export function goModeSelect(game: Game): void {
  game.screens.replace(
    new ModeSelectScreen({
      onBack: () => goTitle(game),
      onMarket: () => game.screens.replace(new MarketScreen(() => goModeSelect(game))),
      onStars: () => goLevelMap(game),
      onTrophies: () => game.screens.replace(new TrophyBoardScreen(() => goModeSelect(game))),
      onFighters: () => goFighterBoard(game),
      onFighter: (id) => game.screens.replace(new FighterPageScreen(id, () => goModeSelect(game))),
      onSettings: () =>
        game.screens.push(
          new SettingsScreen(
            () => game.screens.pop(),
            // After a load or a reset the hub below shows the old save: rebuild it.
            () => goModeSelect(game),
            () => playLesson(game),
          ),
        ),
    }),
  );
  warmSetupFighter(game.save);
}

/** `?replaylab` dev tool — sim-determinism harness (see ReplayLabScreen). */
export function goReplayLab(game: Game): void {
  game.screens.replace(new ReplayLabScreen());
}

export function goLevelMap(game: Game, arrival?: MapArrival): void {
  game.screens.replace(
    new LevelMapScreen({
      onPickLevel: (levelId) => goCharacterSelect(game, levelId),
      arrival,
      onBack: () => goModeSelect(game),
    }),
  );
}

type ReviewLevel = (selection: string) => void;

export function goCharacterSelect(game: Game, levelId: number, characterId?: string, review?: ReviewLevel): void {
  if (!isCampaignLevelOpen(levelId, game.save)) return goLevelMap(game);
  // The backdrop decodes while fighter and weapon are picked. A failed load
  // only leaves the painted stand-in, so it is not an error here.
  void preloadStage(levelById(levelId).stageId, levelId).catch(() => undefined);
  game.screens.replace(
    new CharacterSelectScreen({
      onPick: (picked) => goWeaponSelect(game, levelId, picked, review),
      onResults: review,
      onBack: () => goLevelMap(game),
    }, { levelId, characterId }),
  );
}

export function goWeaponSelect(game: Game, levelId: number, characterId: string, review?: ReviewLevel): void {
  if (!isCampaignLevelOpen(levelId, game.save)) return goLevelMap(game);
  game.screens.replace(
    new WeaponSelectScreen({
      onPick: (weaponId) => startLevel(game, levelId, characterId, weaponId),
      onBack: () => goCharacterSelect(game, levelId, characterId, review),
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
  if (!isCampaignLevelOpen(levelId, game.save)) return goLevelMap(game);
  const stageId = levelById(levelId).stageId;
  if (stageDecoded(stageId, levelId)) {
    openLevel(game, levelId, characterId, weaponId);
    return;
  }
  const from = game.screens.top;
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, BACKDROP_WAIT_MS));
  void Promise.race([preloadStage(stageId, levelId).catch(() => undefined), timeout]).then(() => {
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
  if (!isCampaignLevelOpen(levelId, game.save)) return goLevelMap(game);
  rememberHero(characterId, weaponId);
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
  if (!game.input.isTouch && !game.save.lessonDone && !game.save.settings.controlsSeen) {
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

  const won = result.won;
  const hasNext = won && isCampaignLevelOpen(result.levelId + 1, save);
  // The results wipe the fight's last picture away: keep it before the fight leaves.
  if (!result.victory) keepLastFrame(game);
  // A revisit reads the original receipt. It cannot run applyFight or persist again.
  const { levelId } = result;
  const victory = result.victory;
  const arrival = victory && bossArrival(victory.bossId, payouts);
  const route = arrival && { level: arrival.destination, rewards: () => review(characterId) };
  const map = () => goLevelMap(game, route);
  const frames = result.stats.frames;
  const review: ReviewLevel = selection => {
    game.screens.replace(new ResultsScreen({
      header: { won, characterId, mode: 'campaign', levelId },
      frames, payouts,
      onNext: hasNext ? () => goCharacterSelect(game, levelId + 1, selection, review) : undefined,
      onRetry: () => startLevel(game, levelId, characterId, weaponId),
      onMap: map,
      onMarket: () => game.screens.replace(new MarketScreen(map)),
    }));
  };
  if (!victory || !route) return review(characterId);
  game.screens.replace(new BossStoryScreen(victory, () => goLevelMap(game, { ...route, reveal: arrival })));
}
