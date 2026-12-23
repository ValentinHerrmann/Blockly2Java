/**
 * @license
 * Copyright 2019 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

// Former goog.module ID: Blockly.utils.idGenerator

/**
 * Legal characters for the universally unique IDs.  Should be all on
 * a US keyboard.  No characters that conflict with XML or JSON.
 * Requests to remove additional 'problematic' characters from this
 * soup will be denied.  That's your failure to properly escape in
 * your own environment.  Issues #251, #625, #682, #1304.
 */
const soup =
  '!#$%()*+,-./:;=?@[]^_`{|}~' +
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/**
 * Namespace object for internal implementations we want to be able to
 * stub in tests. Do not use externally.
 *
 * @internal
 */
const internal = {
  /**
   * Generate a random unique ID.  This should be globally unique.
   * 87 characters ^ 20 length is greater than 128 bits (better than a UUID).
   *
   * @returns A globally unique ID string.
   */
  genUid: () => {
    const length = 20;
    const soupLength = soup.length;
    const id = [];
    for (let i = 0; i < length; i++) {
      id[i] = soup.charAt(randomInt(soupLength));
    }
    return id.join('');
  },
};
export const TEST_ONLY = internal;

/**
 * Return a uniformly distributed random integer in [0, max) for integer
 * max <= 2^32. Uses cryptographically secure source when possible.
 */
export function randomInt(max: number): number {
  if (max <= 0) return 0;
  // Mask to the next power of two and redraw values that are too large.
  // A plain `% max` would make small results more likely.
  const mask = 0xffffffff >>> Math.clz32((max - 1) || 1);
  let value: number;
  do {
    value = (secureRandomUint32() & mask) >>> 0;
  } while (value >= max);
  return value;
}

function secureRandomUint32(): number {
  if (typeof globalThis !== 'undefined' && (globalThis as any).crypto && typeof (globalThis as any).crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    (globalThis as any).crypto.getRandomValues(arr);
    return arr[0];
  }
  try {
    const nodeCrypto = require('node:crypto');
    return nodeCrypto.randomBytes(4).readUInt32LE(0);
  } catch (e) {
    // NOSONAR: intentional non-crypto fallback for environments without crypto.
    return Math.floor(Math.random() * 0x100000000); // NOSONAR
  }
}

/** Return a numeric suffix string similar to String(Math.random()).substring(2) */
export function randomSuffix(digits = 10): string {
  let s = '';
  for (let i = 0; i < digits; i++) {
    s += randomInt(10).toString();
  }
  return s;
}

/** Next unique ID to use. */
let nextId = 0;

/**
 * Generate the next unique element IDs.
 * IDs are compatible with the HTML4 'id' attribute restrictions:
 * Use only ASCII letters, digits, '_', '-' and '.'
 *
 * For UUIDs use genUid (below) instead; this ID generator should
 * primarily be used for IDs that end up in the DOM.
 *
 * @returns The next unique identifier.
 */
export function getNextUniqueId(): string {
  return 'blockly-' + (nextId++).toString(36);
}

/**
 * Generate a random unique ID.
 *
 * @see internal.genUid
 * @returns A globally unique ID string.
 */
export function genUid(): string {
  return internal.genUid();
}
