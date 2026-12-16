'use strict'
/**
 * Organisation API keys for the public API (/api/v1).
 * Format: lun_<prefix8>_<secret32> — shown ONCE at creation; only the SHA-256
 * of the full key is stored. Keys are scoped to one company and to explicit scopes.
 */
const crypto = require('crypto')

const SCOPES = ['shipments:read', 'shipments:write', 'events:write']
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex')

function createApiKeyService({ repo }) {
  return {
    SCOPES,
    async create(company_id, { name, scopes }, { userId } = {}) {
      const nm = String(name || '').trim().slice(0, 100)
      if (!nm) { const e = new Error('name is required'); e.status = 400; throw e }
      const sc = Array.isArray(scopes) && scopes.length ? scopes : ['shipments:read']
      const bad = sc.filter(s => !SCOPES.includes(s))
      if (bad.length) { const e = new Error(`unknown scopes: ${bad.join(', ')}`); e.status = 400; throw e }
      const prefix = crypto.randomBytes(4).toString('hex')
      const key = `lun_${prefix}_${crypto.randomBytes(24).toString('base64url')}`
      const row = await repo.createApiKey({ company_id, name: nm, key_prefix: `lun_${prefix}`, key_hash: sha256(key), scopes: sc, created_by: userId || null })
      await repo.audit(company_id, { actor_user_id: userId, action: 'api_key.created', detail: { id: row.id, prefix: `lun_${prefix}`, scopes: sc } })
      return { id: row.id, name: nm, key_prefix: `lun_${prefix}`, scopes: sc, key }    // key returned once
    },
    async rotate(company_id, id, { userId } = {}) {
      const keys = await repo.listApiKeys(company_id)
      const old = keys.find(k => k.id === Number(id) && !k.revoked_at)
      if (!old) { const e = new Error('API key not found'); e.status = 404; throw e }
      const fresh = await this.create(company_id, { name: old.name, scopes: old.scopes }, { userId })
      await repo.revokeApiKey(company_id, id)
      await repo.audit(company_id, { actor_user_id: userId, action: 'api_key.rotated', detail: { old: Number(id), new: fresh.id } })
      return fresh
    },
    async revoke(company_id, id, { userId } = {}) {
      const ok = await repo.revokeApiKey(company_id, id)
      if (ok) await repo.audit(company_id, { actor_user_id: userId, action: 'api_key.revoked', detail: { id: Number(id) } })
      return ok
    },
    list: company_id => repo.listApiKeys(company_id),   // never includes hashes or secrets

    /** Express middleware: Authorization: Bearer lun_… (or X-API-Key). Sets req.apiClient. */
    middleware(requiredScope) {
      return async (req, res, next) => {
        const h = req.headers.authorization || ''
        const key = h.startsWith('Bearer lun_') ? h.slice(7) : (req.headers['x-api-key'] || '')
        if (!/^lun_[0-9a-f]{8}_[A-Za-z0-9_-]{20,64}$/.test(key)) return res.status(401).json({ error: 'Valid API key required' })
        let row
        try { row = await repo.getApiKeyByHash(sha256(key)) } catch { return res.status(503).json({ error: 'Authorization temporarily unavailable' }) }
        if (!row || row.revoked_at) return res.status(401).json({ error: 'Valid API key required' })
        if (requiredScope && !(row.scopes || []).includes(requiredScope)) return res.status(403).json({ error: `API key lacks scope ${requiredScope}` })
        req.apiClient = { company_id: row.company_id, key_id: row.id, scopes: row.scopes }
        repo.touchApiKey(row.id).catch(() => {})
        next()
      }
    },
  }
}

module.exports = { createApiKeyService, SCOPES, sha256 }
