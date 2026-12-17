'use strict'
/**
 * Terms and Conditions acceptance (migration 0015, page src/pages/Terms.jsx).
 *
 *  • Sign-up (email): the "I agree" tick is required; the acceptance is recorded with the account.
 *  • Everyone else (existing users, Google sign-ups, and everyone after the terms change):
 *    the app shows an "agree to continue" screen until POST /api/auth/accept-terms is called.
 *  • Change TERMS_VERSION only when the meaning of the terms changes: everyone is asked again.
 *  • Fail-open: if the table doesn't exist yet (migration 0015 not applied) or the database
 *    errors, nobody is blocked — a warning is logged instead.
 */
const TERMS_VERSION = '2026-12-17'

const missingTable = e => /terms_acceptances/.test(String(e && e.message)) || (e && e.code === 'ER_NO_SUCH_TABLE')

/** { accepted, version, unavailable? } */
async function termsStatus(db, userId) {
  if (!userId) return { accepted: false, version: TERMS_VERSION }
  try {
    const [rows] = await db.query('SELECT id FROM terms_acceptances WHERE user_id = ? AND terms_version = ? LIMIT 1', [userId, TERMS_VERSION])
    return { accepted: !!(rows && rows.length), version: TERMS_VERSION }
  } catch (e) {
    console.warn('[terms] cannot read acceptances — not blocking sign-in' + (missingTable(e) ? ' (run migration 0015)' : ''), e.code || e.message)
    return { accepted: true, version: TERMS_VERSION, unavailable: true }
  }
}

/** Record that the user agreed to the current version. Returns true when stored. */
async function recordAcceptance(db, userId, req) {
  const ip = req ? String(req.ip || (req.headers && req.headers['x-forwarded-for']) || '').slice(0, 64) || null : null
  const ua = req && req.headers ? String(req.headers['user-agent'] || '').slice(0, 255) || null : null
  try {
    await db.query(
      'INSERT IGNORE INTO terms_acceptances (user_id, terms_version, ip, user_agent) VALUES (?, ?, ?, ?)',
      [userId, TERMS_VERSION, ip, ua])
    return true
  } catch (e) {
    console.warn('[terms] could not record acceptance' + (missingTable(e) ? ' (run migration 0015)' : ''), e.code || e.message)
    return false
  }
}

/** Adds terms_accepted / terms_version to a user object sent to the browser. */
async function withTerms(db, user) {
  if (!user) return user
  const s = await termsStatus(db, user.id)
  return { ...user, terms_accepted: s.accepted, terms_version: s.version }
}

const isAgreed = v => v === true || v === 'true' || v === 1 || v === '1' || v === 'on'

module.exports = { TERMS_VERSION, termsStatus, recordAcceptance, withTerms, isAgreed }
