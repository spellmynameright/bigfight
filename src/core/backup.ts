import { normalizeSave } from './save';
import type { SaveData } from '../data/types';

/**
 * A pasteable copy of the save. Safari can drop site storage after a week away,
 * so the code is text a player can keep in a message.
 * Shape: BF2.<base64url of the cleaned JSON>.<8 hex chars of fnv-1a over that payload>
 */
export function exportSave(save: SaveData): string {
  return packSaveCode(JSON.stringify(normalizeSave(save)));
}

/** A damaged or foreign code returns null and writes nothing. */
export function importSave(code: string): SaveData | null {
  if (typeof code !== 'string') return null;
  const match = /^BF2\.([A-Za-z0-9_-]+)\.([0-9a-f]{8})$/.exec(code);
  if (!match) return null;
  const payload = match[1]!;
  const checksum = match[2]!;
  if (fnv1a32(payload) !== checksum) return null;
  const json = decodePayload(payload);
  if (json === null) return null;
  try {
    const parsed = JSON.parse(json) as unknown;
    // A code is only ever made by exportSave, which writes a version 2 save object.
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    if ((parsed as { version?: unknown }).version !== 2) return null;
    return normalizeSave(parsed);
  } catch {
    return null;
  }
}

/** Wrap a JSON string in the backup format. Tests use this to feed dirty JSON. */
export function packSaveCode(json: string): string {
  const payload = encodePayload(json);
  return `BF2.${payload}.${fnv1a32(payload)}`;
}

export function fnv1a32(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function encodePayload(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodePayload(payload: string): string | null {
  try {
    const pad = payload.length % 4 === 0 ? '' : '='.repeat(4 - (payload.length % 4));
    const binary = atob(payload.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
