import assert from 'node:assert/strict';
import test from 'node:test';
import { freshSave } from '../core/save';
import { CHARACTERS } from '../data/characters';
import { SIDEKICKS } from '../data/sidekicks';
import { WEAPONS } from '../data/weapons';
import { fighterOffer, missingWords, sidekickOffer, weaponOffer, yourFighter } from './marketOffer';
import { MATERIAL_IDS } from './icons';

const craftable = WEAPONS.filter((weapon) => !weapon.starter);
const goldFighters = CHARACTERS.filter((def) => def.unlock.type === 'gold');

test('one thing missing says how many more, in the plain name', () => {
  assert.equal(missingWords([{ id: 'boneShard', name: 'Bone Shards', need: 5, have: 2 }]), 'NEED 3 MORE BONE SHARDS');
  assert.equal(missingWords([{ id: 'feather', name: 'Feathers', need: 2, have: 1 }]), 'NEED 1 MORE FEATHER');
  assert.equal(missingWords([{ id: 'gold', name: 'Gold', need: 750, have: 0 }]), 'NEED 750 MORE GOLD');
});

test('several things missing are listed with AND, and what you have enough of is left out', () => {
  assert.equal(missingWords([
    { id: 'boneShard', name: 'Bone Shards', need: 5, have: 2 },
    { id: 'feather', name: 'Feathers', need: 2, have: 0 },
  ]), 'NEED 3 BONE SHARDS AND 2 FEATHERS');
  assert.equal(missingWords([
    { id: 'boneShard', name: 'Bone Shards', need: 5, have: 2 },
    { id: 'slimeGoo', name: 'Slime Goo', need: 1, have: 4 },
    { id: 'feather', name: 'Feathers', need: 2, have: 0 },
    { id: 'energyCore', name: 'Energy Cores', need: 1, have: 0 },
  ]), 'NEED 3 BONE SHARDS, 2 FEATHERS AND 1 ENERGY CORE');
});

test('a fresh save can craft nothing, and every button says what is missing', () => {
  const save = freshSave();
  for (const weapon of craftable) {
    const offer = weaponOffer(save, weapon);
    assert.equal(offer.state, 'short', weapon.id);
    assert.match(offer.word, /^NEED \d/, weapon.id);
    assert.ok(offer.price.length > 0 && offer.price.every((part) => part.have === 0), weapon.id);
  }
  for (const weapon of WEAPONS.filter((entry) => entry.starter)) assert.equal(weaponOffer(save, weapon).word, 'YOURS');
});

test('enough of every material says CRAFT, and a crafted weapon says YOURS', () => {
  const save = freshSave();
  for (const id of MATERIAL_IDS) save.materials[id] = 99;
  for (const weapon of craftable) {
    assert.deepEqual([weaponOffer(save, weapon).state, weaponOffer(save, weapon).word], ['ready', 'CRAFT'], weapon.id);
  }
  save.craftedWeapons.push(craftable[0]!.id);
  assert.deepEqual([weaponOffer(save, craftable[0]!).state, weaponOffer(save, craftable[0]!).word], ['owned', 'YOURS']);
});

test('one short of a recipe names exactly that one thing', () => {
  for (const weapon of craftable) {
    for (const id of MATERIAL_IDS) {
      const need = weapon.recipe[id] ?? 0;
      if (need === 0) continue;
      const save = freshSave();
      for (const other of MATERIAL_IDS) save.materials[other] = weapon.recipe[other] ?? 0;
      save.materials[id] = need - 1;
      const offer = weaponOffer(save, weapon);
      assert.equal(offer.state, 'short');
      assert.match(offer.word, /^NEED 1 MORE [A-Z ]+$/, `${weapon.id} ${id}: ${offer.word}`);
    }
  }
});

test('gold fighters and sidekicks: what is missing, then UNLOCK, then YOURS', () => {
  for (const def of goldFighters) {
    const save = freshSave();
    const cost = def.unlock.type === 'gold' ? def.unlock.cost : 0;
    assert.equal(fighterOffer(save, def).word, `NEED ${cost.toLocaleString('en-US')} MORE GOLD`);
    save.gold = cost;
    assert.equal(fighterOffer(save, def).word, 'UNLOCK');
    save.purchasedCharacters.push(def.id);
    assert.equal(fighterOffer(save, def).word, 'YOURS');
  }
  for (const sidekick of SIDEKICKS) {
    const save = freshSave();
    save.gold = sidekick.goldCost - 1;
    assert.equal(sidekickOffer(save, sidekick).word, 'NEED 1 MORE GOLD');
    save.gold = sidekick.goldCost;
    assert.equal(sidekickOffer(save, sidekick).word, 'UNLOCK');
    save.ownedSidekicks.push(sidekick.id);
    assert.equal(sidekickOffer(save, sidekick).word, 'YOURS');
  }
});

test('the market dresses the fighter you have played most, never a locked one', () => {
  const save = freshSave();
  assert.equal(yourFighter(save), CHARACTERS[0]!.id);
  save.mastery = { volt: 100, kaze: 400 };
  assert.equal(yourFighter(save), 'kaze');
  const locked = goldFighters[0]!;
  save.mastery[locked.id] = 5000;
  assert.equal(yourFighter(save), 'kaze');
});
