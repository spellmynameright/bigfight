import { setPlaytestLook } from '../../../rigs/ApprovedRig';
import { approvedStyleFor } from '../../../rigs/approvedStyles';
import { buildRelic } from '../relic';
import type { ConceptSubject, LabLook } from '../types';
import { buildVanguard } from '../vanguard';
import { buildWildform } from '../wildform';
import { buildVoltModelled, loadVoltModelled, voltModelledLoaded } from '../voltModelled';
import { Sculpt } from './sculpt';
import { heroes } from './heroes';
import { creatures } from './creatures';

function build(subject: ConceptSubject) {
  const base =
    subject.id === 'volt' ? buildVoltModelled : { relic: buildRelic, wildform: buildWildform, vanguard: buildVanguard }[approvedStyleFor(subject.id)];
  const model = new Sculpt(base(subject));
  const sculpt = heroes[subject.id] ?? creatures[subject.id];
  if (!sculpt) throw new Error(`Missing cast design for ${subject.id}`);
  sculpt(model);
  return model.finish();
}

const cast: LabLook = { key: 'cast', label: 'NEW', build, inkScale: 0.9 };
const volt: LabLook = { ...cast, load: loadVoltModelled, loaded: voltModelledLoaded };

export function castLook(id: string): LabLook {
  return id === 'volt' ? volt : cast;
}

export async function prepareCast(): Promise<void> {
  if (!voltModelledLoaded()) await loadVoltModelled();
  setPlaytestLook(castLook);
}
