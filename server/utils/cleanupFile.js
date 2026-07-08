'use strict'

const fs = require('fs')

/**
 * Safely delete a multer temp file after extraction is fully complete.
 *
 * Why this exists:
 *   Windows holds file handles briefly after fs.readFileSync / mammoth /
 *   xlsx.readFile / Tesseract.recognize return, causing EBUSY on unlinkSync.
 *   fs.promises.rm with maxRetries retries automatically (built-in Node ≥ 16.4).
 *   If that still fails we defer a final attempt via setTimeout rather than
 *   surfacing the error to the caller — a failed cleanup must never abort a
 *   successful extraction.
 *
 * Safe across: PDF, OCR, Excel, DOCX, CSV, plain-text, unsupported-type paths.
 * Safe on:     Windows (EBUSY/EPERM), Linux, macOS (ENOENT is silenced).
 *
 * @param {string} filePath  Absolute path to the temp file to delete.
 * @returns {Promise<void>}  Always resolves — never rejects.
 */
async function cleanupFile(filePath) {
  if (!filePath) return

  try {
    await fs.promises.rm(filePath, {
      force:      true,   // silences ENOENT — file may already be gone
      maxRetries: 10,     // retry up to 10× on EBUSY (Windows file-lock)
      retryDelay: 500,    // 500 ms between retries → up to 5 s total
    })
  } catch (err) {
    // ENOENT: file already deleted — nothing to do
    if (err.code === 'ENOENT') return

    // EBUSY / EPERM: OS still holds a handle despite retries — defer
    console.warn(`[cleanup] Upload cleanup deferred: "${filePath}" (${err.code || err.message})`)
    setTimeout(() => {
      fs.promises.rm(filePath, { force: true }).catch(e => {
        // Final failure — log and give up; temp dir is eventually purged by OS
        console.warn(`[cleanup] Deferred cleanup failed: "${filePath}" (${e.code || e.message})`)
      })
    }, 3000)
  }
}

module.exports = { cleanupFile }
