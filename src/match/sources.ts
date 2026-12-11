import { FighterBot } from '../ai/FighterBot';
import type { IIntentSource } from '../contracts';
import type { MatchConfig } from './MatchConfig';

export function buildIntentSources(config: MatchConfig, localSource: IIntentSource): IIntentSource[] {
  return config.players.map(({ cpuLevel, slot }) => cpuLevel === undefined ? localSource
    : new FighterBot(cpuLevel, (config.seed ^ Math.imul(slot + 1, 0x9e3779b9)) >>> 0));
}
