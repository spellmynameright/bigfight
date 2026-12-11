import type { FighterLike, HitResult } from '../combat/types';
import type { Fighter } from '../entities/Fighter';
import { Mob } from '../entities/Mob';
import type { MatchState } from './MatchState';

/**
 * The resolver passes the same result to the victim and attacker, in that order.
 * Observe the real callbacks so shield blocks and destructible projectiles give no credit.
 */
export class HitStats {
  private readonly attackers = new WeakSet<FighterLike>();
  private contact: { victim: Fighter; result: HitResult; counted: boolean } | undefined;

  constructor(private readonly state: MatchState) {}

  watchVictim(victim: Fighter): void {
    const onHit = victim.onHit.bind(victim);
    victim.onHit = (result) => {
      this.contact = { victim, result, counted: !this.state.ended };
      const slot = this.state.slots[victim.slotIndex];
      if (slot && !this.state.ended) slot.damageTaken += result.damage;
      onHit(result);
    };
  }

  watchAttacker(attacker: FighterLike & { slotIndex?: number }): void {
    if (attacker.slotIndex === undefined || attacker.slotIndex < 0 || this.attackers.has(attacker)) return;
    this.attackers.add(attacker);
    const onDealtHit = attacker.onDealtHit.bind(attacker);
    attacker.onDealtHit = (result) => {
      const slot = this.state.slots[attacker.slotIndex ?? -1];
      if (slot && this.contact?.result === result) {
        if (this.contact.counted) slot.damageDealt += result.damage;
        if (this.contact.counted && this.contact.victim instanceof Mob) this.contact.victim.lastPlayerHit = attacker.slotIndex!;
        this.contact = undefined;
      }
      onDealtHit(result);
    };
  }

  clearContact(): void {
    this.contact = undefined;
  }
}
