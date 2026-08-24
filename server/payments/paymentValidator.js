'use strict';

/**
 * paymentValidator.js — Input validation for Paynow payment endpoints
 *
 * Returns arrays of error strings. An empty array means validation passed.
 * No external dependencies — plain JS predicates only.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Validate POST /api/payments/paynow/initiate body */
function validateInitiate(body = {}) {
  const errors = [];
  const amount = Number(body.amount);

  if (!body.amount || isNaN(amount) || amount <= 0) {
    errors.push('amount must be a positive number');
  } else if (amount > 1_000_000) {
    errors.push('amount exceeds the maximum allowed value');
  }

  if (!body.email || !EMAIL_RE.test(String(body.email).trim())) {
    errors.push('a valid email address is required');
  }

  const name = String(body.name || '').trim();
  if (name.length < 2 || name.length > 255) {
    errors.push('name is required and must be 2–255 characters');
  }

  const desc = String(body.description || '').trim();
  if (desc.length < 3 || desc.length > 500) {
    errors.push('description is required and must be 3–500 characters');
  }

  return errors;
}

/** Validate a payment reference path param */
function validateStatusRef(ref) {
  const r = String(ref || '').trim();
  if (r.length < 4 || r.length > 128) {
    return ['reference must be 4–128 characters'];
  }
  return [];
}

module.exports = { validateInitiate, validateStatusRef };
