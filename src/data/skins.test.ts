import assert from 'node:assert/strict';
import test from 'node:test';
import { CHARACTERS } from './characters';
import {
  MIN_SKIN_HUE_GAP_DEG,
  SKINS,
  TITLES,
  hueDistanceDeg,
  paletteFor,
  rgbHueDeg,
} from './skins';

test('every colour stays clear of every original glow', () => {
  const originals = CHARACTERS.map((character) => rgbHueDeg(character.palette.glow));
  for (const skin of SKINS) {
    const hue = rgbHueDeg(skin.glow);
    for (let index = 0; index < originals.length; index += 1) {
      const gap = hueDistanceDeg(hue, originals[index]!);
      assert.ok(gap >= MIN_SKIN_HUE_GAP_DEG, `${skin.id} is ${gap.toFixed(1)} degrees from fighter ${index}`);
    }
  }
});

test('a colour changes glow and accent and keeps the fighter core', () => {
  const original = paletteFor('volt', '');
  const lime = paletteFor('volt', 'volt_lime');
  assert.equal(lime.core, original.core);
  assert.equal(lime.glow, 0xaef50a);
  assert.notEqual(lime.glow, original.glow);
  assert.notEqual(lime.accent, original.accent);
  lime.glow = 1;
  assert.equal(paletteFor('volt', 'volt_lime').glow, 0xaef50a);
  original.core = 1;
  assert.notEqual(paletteFor('volt', '').core, 1);
  assert.equal(paletteFor('volt', 'nope').glow, paletteFor('volt', '').glow);
  assert.equal(paletteFor('volt', 'kaze_lime').glow, paletteFor('volt', '').glow);
});

test('each fighter has three colours and two titles, plus the board colour and row titles', () => {
  assert.equal(SKINS.length, CHARACTERS.length * 3 + 1);
  assert.equal(TITLES.length, CHARACTERS.length * 2 + 6);
  assert.equal(SKINS.filter((skin) => skin.forCharacter === '*').length, 1);
  for (const character of CHARACTERS) {
    const skins = SKINS.filter((skin) => skin.forCharacter === character.id);
    assert.deepEqual(
      skins.map((skin) => skin.unlock),
      [
        { kind: 'mastery', level: 3 },
        { kind: 'mastery', level: 6 },
        { kind: 'mastery', level: 9 },
      ],
    );
    assert.equal(skins.every((skin) => skin.glow !== character.palette.glow), true);
    const titles = TITLES.filter(
      (title) => title.unlock.kind === 'mastery' && title.unlock.characterId === character.id,
    );
    assert.equal(titles.length, 2);
  }
});

test('colour and title names are short words', () => {
  for (const skin of SKINS) plainWords(skin.name, 8, 18);
  for (const title of TITLES) plainWords(title.name, 8, 18);
});

function plainWords(text: string, maxWord: number, maxLen: number): void {
  assert.equal(text.includes('\u2014'), false, text);
  assert.ok(text.length <= maxLen, text);
  for (const word of text.split(/\s+/)) {
    const bare = word.replace(/[^A-Za-z0-9]/g, '');
    assert.ok(bare.length > 0 && bare.length <= maxWord, `${text} / ${word}`);
  }
}
