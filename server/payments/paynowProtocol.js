'use strict';

/**
 * paynowProtocol.js — Paynow message decoding and hash verification
 *
 * Single implementation shared by every Paynow code path (initiate responses,
 * poll responses and result-URL status updates).
 *
 * Protocol (developers.paynow.co.zw → "Validating Hash", "Status Update"):
 *   1. Split the message on '&', then each pair on the first '='.
 *   2. URL-decode each value ('+' is a space, %XX is a byte of UTF-8).
 *   3. Concatenate every value EXCEPT hash, in the order they appear.
 *   4. Append the integration key.
 *   5. SHA-512, uppercase hex, compare with the message's hash.
 *
 * Values are decoded exactly once and are never trimmed or otherwise altered
 * before hashing. A message that cannot be decoded unambiguously (invalid
 * UTF-8 escapes, missing keys, duplicate keys) is rejected as malformed rather
 * than partially parsed.
 */

const crypto  = require('crypto');
const express = require('express');

const MAX_MESSAGE_BYTES = 16 * 1024;
const HASH_RE = /^[0-9A-F]{128}$/i;

/**
 * Decode one application/x-www-form-urlencoded component.
 * A '%' not followed by two hex digits is kept literally (same behaviour as the
 * official Paynow Node SDK). Returns null if the escapes are not valid UTF-8.
 */
function formDecode(str) {
  const prepared = String(str)
    .replace(/%(?![0-9a-f]{2})/gi, '%25')
    .replace(/\+/g, '%20');
  try {
    return decodeURIComponent(prepared);
  } catch {
    return null;
  }
}

/**
 * Parse a raw Paynow message.
 * @param {string|Buffer} raw
 * @returns {{ ok: true, pairs: Array<[string,string]>, fields: object }
 *          | { ok: false, error: string }}
 *   pairs  — [lowercased key, decoded value] in message order (hash included)
 *   fields — same data keyed by lowercased name
 */
function parseMessage(raw) {
  if (Buffer.isBuffer(raw)) raw = raw.toString('utf8');
  if (typeof raw !== 'string') return { ok: false, error: 'not_a_string' };
  if (Buffer.byteLength(raw, 'utf8') > MAX_MESSAGE_BYTES) return { ok: false, error: 'too_large' };

  const text = raw.startsWith('?') ? raw.slice(1) : raw;
  const pairs  = [];
  const fields = Object.create(null);

  for (const segment of text.split('&')) {
    if (segment === '') continue;              // tolerate trailing / doubled '&'
    const eq = segment.indexOf('=');
    if (eq <= 0) return { ok: false, error: 'malformed_pair' };

    const key   = formDecode(segment.slice(0, eq));
    const value = formDecode(segment.slice(eq + 1));
    if (key === null || value === null) return { ok: false, error: 'invalid_encoding' };

    const name = key.toLowerCase();
    if (!name) return { ok: false, error: 'malformed_pair' };
    // A repeated field would let the hashed value differ from the value we act on.
    if (name in fields) return { ok: false, error: 'duplicate_field' };

    pairs.push([name, value]);
    fields[name] = value;
  }

  if (!pairs.length) return { ok: false, error: 'empty' };
  return { ok: true, pairs, fields: { ...fields } };
}

/** SHA-512 over the concatenated values + integration key, uppercase hex. */
function computeHash(values, integrationKey) {
  return crypto.createHash('sha512')
    .update(values.join('') + String(integrationKey), 'utf8')
    .digest('hex')
    .toUpperCase();
}

/** Verify the hash of an already-parsed message. */
function verifyPairs(pairs, integrationKey) {
  if (!integrationKey) return false;
  const hashPair = pairs.find(([name]) => name === 'hash');
  if (!hashPair || !HASH_RE.test(hashPair[1])) return false;

  const values = pairs.filter(([name]) => name !== 'hash').map(([, value]) => value);
  if (!values.length) return false;

  const expected = Buffer.from(computeHash(values, integrationKey), 'utf8');
  const received = Buffer.from(hashPair[1].toUpperCase(), 'utf8');
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

/**
 * Parse and verify a raw message in one step.
 * @returns {{ valid: boolean, fields?: object, error?: string }}
 */
function parseAndVerify(raw, integrationKey) {
  const parsed = parseMessage(raw);
  if (!parsed.ok) return { valid: false, error: parsed.error };
  if (!verifyPairs(parsed.pairs, integrationKey)) {
    return { valid: false, fields: parsed.fields, error: 'hash_mismatch' };
  }
  return { valid: true, fields: parsed.fields };
}

/**
 * Map a Paynow status string onto our three outcomes.
 *   paid    — Paid, Awaiting Delivery, Delivered (payment succeeded)
 *   failed  — Cancelled, Failed, Disputed, Refunded (terminal, never activate)
 *   pending — Created, Sent, Awaiting Payment, anything unrecognised
 */
function normaliseStatus(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'paid' || s === 'awaiting delivery' || s === 'delivered') return 'paid';
  if (s === 'cancelled' || s === 'failed' || s === 'disputed' || s === 'refunded') return 'failed';
  return 'pending';
}

/** Compare two money amounts to the cent. */
function amountsMatch(a, b) {
  const x = Number(a); const y = Number(b);
  return Number.isFinite(x) && Number.isFinite(y) && Math.round(x * 100) === Math.round(y * 100);
}

/** Poll URLs come from Paynow; refuse to POST anywhere else. */
function isPaynowUrl(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' && (u.hostname === 'paynow.co.zw' || u.hostname.endsWith('.paynow.co.zw'));
  } catch {
    return false;
  }
}

/**
 * Route-level body parser for result-URL callbacks: keeps the body as the raw
 * string so it is decoded once, in order, by parseMessage().
 */
const rawBody = express.text({ type: () => true, limit: MAX_MESSAGE_BYTES });

module.exports = {
  formDecode, parseMessage, computeHash, verifyPairs, parseAndVerify,
  normaliseStatus, amountsMatch, isPaynowUrl, rawBody,
};
