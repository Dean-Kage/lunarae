'use strict'
/**
 * Organisation type: 'clearing_agent' (default), 'transporter', or 'both'.
 * Stored in companies.company_type (migration 0010). Every read falls back to
 * 'clearing_agent' so sign-in keeps working on a database without 0010.
 */
const db = require('../db')

const TYPES = ['clearing_agent', 'transporter', 'both']

async function companyTypeOf(company_id) {
  if (!company_id) return 'clearing_agent'
  try {
    const [[row]] = await db.query('SELECT company_type FROM companies WHERE id = ?', [company_id])
    return row && TYPES.includes(row.company_type) ? row.company_type : 'clearing_agent'
  } catch { return 'clearing_agent' }
}

/** Adds company_type to a public user object (used in login / register / me / SSO responses). */
async function withType(user) {
  return user ? { ...user, company_type: await companyTypeOf(user.company_id) } : user
}

async function setCompanyType(company_id, type) {
  if (!TYPES.includes(type)) return false
  try { await db.query('UPDATE companies SET company_type = ? WHERE id = ?', [type, company_id]); return true }
  catch { return false }   // column not installed yet — company stays a clearing agent
}

module.exports = { TYPES, companyTypeOf, withType, setCompanyType }
