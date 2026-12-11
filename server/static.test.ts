import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { UNKNOWN_CONTENT_TYPE, contentTypeFor } from './static';

const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));

test('every file the game ships is served as what it is', () => {
  const files = readdirSync(PUBLIC_DIR, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => entry.name);
  assert.ok(files.length > 0, 'public/ holds the files to check');
  const unknown = [...new Set(files.filter((name) => contentTypeFor(name) === UNKNOWN_CONTENT_TYPE))];
  assert.deepEqual(unknown, []);
});

test('pictures, sounds and pages keep their own types', () => {
  assert.equal(contentTypeFor('/app/dist/backgrounds/cavern/far.webp'), 'image/webp');
  assert.equal(contentTypeFor('/app/dist/audio/hit.mp3'), 'audio/mpeg');
  assert.equal(contentTypeFor('/app/dist/index.html'), 'text/html; charset=utf-8');
  assert.equal(contentTypeFor('/app/dist/ICON.PNG'), 'image/png');
  assert.equal(contentTypeFor('/app/dist/save.bin'), UNKNOWN_CONTENT_TYPE);
});
