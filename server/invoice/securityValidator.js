'use strict'

/**
 * server/invoice/securityValidator.js
 *
 * Security validation for uploaded files.
 * - MIME type allowlist
 * - File size limits
 * - Path traversal prevention
 * - Extension validation
 * - Executable / script rejection
 * - Logs every violation
 */

const path = require('path')
const fs   = require('fs')

// ── Allowlists ────────────────────────────────────────────────────────────────

const ALLOWED_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',   // xlsx
  'application/vnd.ms-excel',                                            // xls
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // docx
  'application/msword',                                                  // doc
  'text/csv',
  'text/plain',
  'application/csv',
  'application/octet-stream',   // generic binary — validated by extension
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/tiff',
  'image/heic',
  'image/heif',
  'image/webp',
  'application/xml',
  'text/xml',
  'application/zip',
  'application/x-zip-compressed',
])

const ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.xlsx', '.xls', '.docx', '.doc',
  '.csv', '.txt', '.xml', '.zip',
  '.jpg', '.jpeg', '.png', '.tiff', '.tif', '.heic', '.heif', '.webp',
])

// Extensions that are always blocked regardless of MIME
const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.ps1', '.py', '.rb', '.php',
  '.js', '.ts', '.msi', '.dll', '.vbs', '.hta', '.pif', '.com',
  '.scr', '.jar', '.class', '.war', '.ear', '.swf',
])

// Maximum file size: 50 MB
const MAX_FILE_SIZE = 50 * 1024 * 1024

// Minimum file size: 64 bytes (avoid empty files)
const MIN_FILE_SIZE = 64

/**
 * Validate an uploaded file.
 *
 * @param {object} file  - multer file object { path, mimetype, originalname, size }
 * @returns {{ valid: boolean, error: string|null, warnings: string[] }}
 */
function validateUpload(file) {
  if (!file) return { valid: false, error: 'No file provided', warnings: [] }

  const warnings = []
  const filename  = String(file.originalname || '').trim()
  const mimetype  = String(file.mimetype || '').toLowerCase()
  const size      = Number(file.size) || 0
  const filePath  = file.path || ''

  // ── 1. Path traversal ──────────────────────────────────────────────────────
  const baseName = path.basename(filename)
  if (baseName !== filename.replace(/[/\\]/g, '_')) {
    logViolation('PATH_TRAVERSAL', filename, filePath)
    return { valid: false, error: 'Invalid filename: path traversal detected', warnings }
  }
  if (/\.\./.test(filename)) {
    logViolation('PATH_TRAVERSAL', filename, filePath)
    return { valid: false, error: 'Invalid filename: directory traversal', warnings }
  }

  // ── 2. Extension check ─────────────────────────────────────────────────────
  const ext = path.extname(filename).toLowerCase()

  if (BLOCKED_EXTENSIONS.has(ext)) {
    logViolation('BLOCKED_EXTENSION', filename, filePath)
    return { valid: false, error: `File type not allowed: ${ext}`, warnings }
  }

  if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
    logViolation('UNKNOWN_EXTENSION', filename, filePath)
    return { valid: false, error: `Unsupported file extension: ${ext}`, warnings }
  }

  // ── 3. MIME type check ─────────────────────────────────────────────────────
  const mimeClean = mimetype.split(';')[0].trim()
  if (mimeClean && !ALLOWED_MIMES.has(mimeClean)) {
    // Some clients send incorrect MIME for valid files — warn but don't block
    warnings.push(`Unexpected MIME type: ${mimeClean}`)
  }

  // ── 4. MIME / extension cross-check ───────────────────────────────────────
  if (mimeClean === 'application/pdf' && ext !== '.pdf') {
    warnings.push(`MIME says PDF but extension is ${ext || 'missing'}`)
  }
  if (mimeClean === 'text/plain' && !['.txt', '.csv'].includes(ext)) {
    warnings.push(`MIME says text/plain but extension is ${ext}`)
  }

  // ── 5. File size ───────────────────────────────────────────────────────────
  if (size > MAX_FILE_SIZE) {
    logViolation('FILE_TOO_LARGE', filename, filePath)
    return { valid: false, error: `File too large: ${(size / 1048576).toFixed(1)} MB (limit 50 MB)`, warnings }
  }
  if (size < MIN_FILE_SIZE) {
    return { valid: false, error: 'File appears to be empty', warnings }
  }

  // ── 6. Null-byte injection ─────────────────────────────────────────────────
  if (filename.includes('\0')) {
    logViolation('NULL_BYTE', filename, filePath)
    return { valid: false, error: 'Invalid filename: null bytes detected', warnings }
  }

  // ── 7. Magic bytes check for PDF ──────────────────────────────────────────
  if (ext === '.pdf' && filePath) {
    try {
      const fd  = fs.openSync(filePath, 'r')
      const buf = Buffer.alloc(5)
      fs.readSync(fd, buf, 0, 5, 0)
      fs.closeSync(fd)
      if (buf.toString('utf8', 0, 4) !== '%PDF') {
        warnings.push('File has .pdf extension but does not start with %PDF signature — may not be a valid PDF')
      }
    } catch (_err) {
      // Can't read magic — not a blocker
    }
  }

  return { valid: true, error: null, warnings }
}

function logViolation(type, filename, filePath) {
  console.warn(`[security] ${type}: filename="${filename}" path="${filePath}"`)
}

/**
 * Express middleware — validates the file after multer stores it.
 * Deletes the file and returns 400 on failure.
 *
 * @param {object}   file     - req.file from multer
 * @param {Function} cleanup  - cleanupFile(path) from utils
 * @returns {{ ok: boolean, error: string|null, warnings: string[] }}
 */
function checkUploadSecurity(file, cleanup = null) {
  const result = validateUpload(file)
  if (!result.valid && file?.path) {
    try { if (cleanup) cleanup(file.path).catch(() => {}) } catch (_) {}
  }
  return result
}

module.exports = { validateUpload, checkUploadSecurity, ALLOWED_MIMES, ALLOWED_EXTENSIONS }
