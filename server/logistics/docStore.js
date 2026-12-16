'use strict'
/**
 * Storage for shipment-file uploads (invoices, packing lists, transport documents…).
 *
 * - Files live OUTSIDE the web root: <repo>/data/shipment-docs/<company_id>/<random>.<ext>
 *   (override with SHIPMENT_DOCS_DIR). They are only served through an
 *   authenticated, company-scoped download route.
 * - Stored names are random; the original filename is kept only in the database.
 * - The type is checked from the file's first bytes, not just its name or the
 *   browser-supplied MIME type.
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const MAX_BYTES = 15 * 1024 * 1024

const KINDS = {
  pdf:  { mime: 'application/pdf', magic: b => b.slice(0, 5).toString('latin1') === '%PDF-' },
  png:  { mime: 'image/png', magic: b => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  jpg:  { mime: 'image/jpeg', magic: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: b => b.slice(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', magic: b => b.slice(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) },
  xls:  { mime: 'application/vnd.ms-excel', magic: b => b.slice(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) },
}
const EXT_ALIAS = { jpeg: 'jpg' }

class UploadError extends Error { constructor(m, status = 400) { super(m); this.status = status } }

function createDocStore({ dir = process.env.SHIPMENT_DOCS_DIR || path.join(__dirname, '..', '..', 'data', 'shipment-docs') } = {}) {
  const root = path.resolve(dir)

  function resolveKey(key) {
    if (typeof key !== 'string' || !/^\d+\/[a-f0-9]{32}\.[a-z]{3,4}$/.test(key)) throw new UploadError('invalid storage key', 500)
    const full = path.resolve(root, key)
    if (!full.startsWith(root + path.sep)) throw new UploadError('invalid storage key', 500)
    return full
  }

  return {
    MAX_BYTES,
    ACCEPT: '.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.xls',
    /** Validate and store a buffer. Returns metadata to record on the shipment. */
    async save(company_id, { buffer, originalname }) {
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new UploadError('the file is empty')
      if (buffer.length > MAX_BYTES) throw new UploadError(`file is larger than ${MAX_BYTES / 1048576} MB`, 413)
      let ext = path.extname(String(originalname || '')).slice(1).toLowerCase()
      ext = EXT_ALIAS[ext] || ext
      const kind = KINDS[ext]
      if (!kind) throw new UploadError('allowed file types: PDF, PNG, JPG, Word (.docx), Excel (.xlsx, .xls)')
      if (!kind.magic(buffer)) throw new UploadError(`the file content does not match a .${ext} file`)
      const key = `${Number(company_id)}/${crypto.randomBytes(16).toString('hex')}.${ext}`
      const full = resolveKey(key)
      await fs.promises.mkdir(path.dirname(full), { recursive: true })
      await fs.promises.writeFile(full, buffer, { flag: 'wx' })
      return {
        storage_key: key, mime_type: kind.mime, size_bytes: buffer.length,
        sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
        filename: path.basename(String(originalname || `document.${ext}`)).replace(/[\r\n"\\]/g, '_').slice(0, 255),
      }
    },
    /** Readable stream for a stored key (company scoping is checked by the caller via the DB row). */
    open(key) {
      const full = resolveKey(key)
      if (!fs.existsSync(full)) throw new UploadError('file is missing from storage', 404)
      return fs.createReadStream(full)
    },
    async remove(key) { try { await fs.promises.unlink(resolveKey(key)) } catch { /* already gone */ } },
  }
}

module.exports = { createDocStore, UploadError, MAX_BYTES }
