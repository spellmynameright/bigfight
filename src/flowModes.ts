import type { Game } from './Game';
import { MODE_TUNING, WILD_FIGHTS, type FightMode } from './data/modes';
import type { MatchConfig } from './match/MatchConfig';
import {
  advanceBossRush, advanceRoad, beginBossRush, beginRoad, bossRushLegs, planBossRushLeg, planEndless,
  planQuick, planRoadLeg, planWild, type EndlessRequest, type ModeRequest, type QuickRequest,
  type RoadRequest, type WildRequest,
} from './match/modePlans';
import { runOutcome, type FightOutcome } from './match/outcome';
import { applyFight } from './progress/apply';
import { reportFromOutcome } from './progress/report';
import type { Payout } from './progress/types';
import { GameplayScreen } from './screens/GameplayScreen';
import { PauseOverlay } from './screens/PauseOverlay';
import { planLaunch, planLesson } from './match/practicePlans';
import { preloadStage } from './stages/plates';
import type { ModeReadoutItem } from './ui/modeReadout';

export { planLaunch, planLesson } from './match/practicePlans';
export type { EndlessRequest, ModeAccess, ModeRequest, QuickRequest, RoadRequest, WildRequest } from './match/modePlans';

export interface LegInfo {
  mode: 'road' | 'bossRush';
  nextLeg: number;
  totalLegs: number;
  previous: FightOutcome;
  retry: boolean;
  skillX10?: number;
  stocks: number;
  runFrames?: number;
  nextBoss?: NonNullable<MatchConfig['level']>['bossId'];
}

export interface ModeHooks {
  betweenLegs?: (info: LegInfo, proceed: () => void) => void;
  onFinish: (outcome: FightOutcome) => void;
  onPause?: (screen: GameplayScreen) => void;
}

/**
 * Bank a finished fight or run and store the save. Call it once from
 * `onFinish`; what it returns is what the results screen shows.
 */
export function bankOutcome(game: Game, outcome: FightOutcome): Payout[] {
  if (outcome.lesson && game.save.lessonDone) return [];
  const payouts = applyFight(game.save, reportFromOutcome(outcome));
  game.persist();
  return payouts;
}

async function play(
  game: Game, match: MatchConfig, mode: FightMode, hooks: ModeHooks, readout?: ModeReadoutItem[], elapsedFrames?: number,
  title?: string,
) {
  const previous = game.screens.top;
  await preloadStage(match.level?.stageId ?? match.stageId!, match.level?.id ?? match.levelId);
  if (game.screens.top !== previous) throw new Error('Left before the fight started');
  return new Promise<{ outcome: FightOutcome; stocksLeft: number }>((resolve) => {
    const player = match.players[0]!;
    const screen = new GameplayScreen({
      match, characterId: player.characterId, fightMode: mode, readout, elapsedFrames, title,
      onPause: hooks.onPause ? () => hooks.onPause?.(screen) : undefined,
      onOutcome: (outcome) => resolve({ outcome, stocksLeft: screen.localStocksLeft }),
    });
    game.screens.replace(screen);
  });
}

function between(hooks: ModeHooks, info: LegInfo): Promise<void> {
  return new Promise((proceed) => {
    if (hooks.betweenLegs) hooks.betweenLegs(info, proceed);
    else proceed();
  });
}

export async function startLaunch(game: Game, request: ModeRequest, hooks: ModeHooks): Promise<void> {
  const outcome = await playPractice(game, planLaunch(request), 'launch', hooks);
  if (outcome) hooks.onFinish({ ...outcome, won: (outcome.distanceX10 ?? 0) > 0 });
}

export async function startLesson(game: Game, request: ModeRequest, hooks: ModeHooks): Promise<void> {
  const outcome = await playPractice(game, planLesson(request), 'campaign', hooks);
  if (outcome) hooks.onFinish(outcome);
}

async function playPractice(game: Game, match: MatchConfig, fightMode: FightMode, hooks: ModeHooks) {
  const from = game.screens.top;
  const painted = preloadStage(match.level!.stageId, match.level!.id);
  await (fightMode === 'launch' ? painted.catch(() => undefined) : painted);
  if (game.screens.top !== from) return undefined;

  return new Promise<FightOutcome | undefined>((resolve) => {
    let restarting = false;
    const characterId = match.players[0]!.characterId;
    const open = () => {
      const screen = new GameplayScreen({
        match, characterId, fightMode,
        onOutcome: resolve,
        onPracticeExit: () => { if (!restarting) resolve(undefined); },
        onPause: () => {
          if (hooks.onPause) {
            hooks.onPause(screen);
            return;
          }
          game.screens.push(new PauseOverlay({
            onRestart: () => {
              restarting = true;
              try { open(); } finally { restarting = false; }
            },
            onQuit: () => {
              if (from) game.screens.replace(from);
              else {
                game.screens.pop();
                game.screens.pop();
              }
            },
          }));
        },
      });
      game.screens.replace(screen);
    };
    open();
  });
}

export async function startQuick(game: Game, request: QuickRequest, hooks: ModeHooks): Promise<void> {
  hooks.onFinish((await play(game, planQuick(request), 'quick', hooks)).outcome);
}

export async function startEndless(game: Game, request: EndlessRequest, hooks: ModeHooks): Promise<void> {
  hooks.onFinish((await play(game, planEndless(request), 'endless', hooks)).outcome);
}

export async function startWild(game: Game, request: WildRequest, hooks: ModeHooks): Promise<void> {
  // The opening names the wild fight itself, not the mode.
  const title = WILD_FIGHTS.find(({ id }) => id === request.wildId)?.name;
  const { outcome } = await play(game, planWild(request), 'wild', hooks, undefined, undefined, title);
  hooks.onFinish({ ...outcome, wildId: request.wildId });
}

export async function startRoad(game: Game, request: RoadRequest, hooks: ModeHooks): Promise<void> {
  let state = beginRoad(request);
  const total = MODE_TUNING.road.legs.length;
  const first = planRoadLeg(request, state);
  const initial = await play(game, first, 'road', hooks, [{ label: 'Fight', value: `1/${total}` }]);
  const legs: [FightOutcome, ...FightOutcome[]] = [initial.outcome];
  let match = first;
  while (true) {
    const outcome = legs[legs.length - 1]!;
    state = advanceRoad(state, outcome.won, outcome.stats.stocksLost,
      match.players.filter(({ teamId }) => teamId !== 1).map(({ characterId }) => characterId));
    if (state.leg > total) break;
    match = planRoadLeg(request, state);
    await between(hooks, { mode: 'road', nextLeg: state.leg, totalLegs: total, previous: outcome,
      retry: !outcome.won, stocks: match.stocks, skillX10: state.skillX10, nextBoss: match.level?.bossId });
    const next = await play(game, match, 'road', hooks, [{ label: 'Fight', value: `${state.leg}/${total}` }]);
    legs.push(next.outcome);
  }
  hooks.onFinish({ ...runOutcome(legs, true), skillX10: state.skillX10 });
}

export async function startBossRush(game: Game, request: ModeRequest, hooks: ModeHooks): Promise<void> {
  let state = beginBossRush();
  const total = bossRushLegs(request).length;
  const nextFight = () => play(game, planBossRushLeg(request, state), 'bossRush', hooks, [
    { label: 'Bosses left', value: String(total - state.bossesBeaten) },
  ], state.frames);
  let result = await nextFight();
  const legs: [FightOutcome, ...FightOutcome[]] = [result.outcome];
  while (true) {
    const { outcome, stocksLeft } = result;
    state = advanceBossRush(state, outcome.won, stocksLeft, outcome.stats.frames, total);
    if (state.ended) break;
    await between(hooks, { mode: 'bossRush', nextLeg: state.bossesBeaten + 1, totalLegs: total, previous: outcome,
      retry: false, stocks: state.stocks, runFrames: state.frames, nextBoss: bossRushLegs(request)[state.bossesBeaten]?.bossId });
    result = await nextFight();
    legs.push(result.outcome);
  }
  hooks.onFinish({ ...runOutcome(legs, state.bossesBeaten === total), bossesBeaten: state.bossesBeaten, runFrames: state.frames });
}
