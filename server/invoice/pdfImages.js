'use strict'
/**
 * Pulls the page images out of a scanned PDF so they can be OCR'd (invoice/ocr.js).
 * Zero dependencies — reads the PDF's image XObjects directly:
 *   DCTDecode (JPEG)                         → passed through as-is
 *   FlateDecode DeviceGray / DeviceRGB, 1 or 8 bits → rebuilt as a PNG (zlib)
 *   CCITTFax / JBIG2 / JPX / Indexed / CMYK-flate    → skipped with a warning
 * Encrypted PDFs are not supported (their streams are ciphered).
 * Images under MIN_SIDE pixels (logos, stamps, signatures) are ignored.
 */
const zlib = require('zlib')

const MIN_SIDE = 300
const MAX_IMAGES = 30

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 }
  return t
})()
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
/** idat = zlib stream of PNG-filtered rows (one filter byte per row) */
function makePng(width, height, bitDepth, colorType, idat) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4)
  ihdr[8] = bitDepth; ihdr[9] = colorType; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
}

const num = (dict, key) => { const m = new RegExp(`/${key}\\s+(\\d+)`).exec(dict); return m ? +m[1] : null }

/**
 * @param {Buffer} pdf
 * @returns {{images: Array<{buffer:Buffer, type:'jpeg'|'png', width:number, height:number}>, warnings:string[]}}
 */
function extractPdfImages(pdf) {
  const warnings = []
  const images = []
  const src = pdf.toString('latin1')
  if (/\/Encrypt\s/.test(src)) return { images, warnings: ['The PDF is encrypted — its images cannot be read for OCR'] }

  const skipped = new Set()
  const objRe = /(\d+)\s+(\d+)\s+obj\b/g
  let m
  while ((m = objRe.exec(src)) && images.length < MAX_IMAGES) {
    const dictStart = src.indexOf('<<', m.index)
    const streamKw = src.indexOf('stream', dictStart)
    const endobj = src.indexOf('endobj', m.index)
    if (dictStart < 0 || streamKw < 0 || (endobj >= 0 && streamKw > endobj)) continue
    const dict = src.slice(dictStart, streamKw)
    if (!/\/Subtype\s*\/Image/.test(dict)) continue

    let dataStart = streamKw + 6
    if (src[dataStart] === '\r') dataStart++
    if (src[dataStart] === '\n') dataStart++
    const len = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict)
    let dataEnd = len ? dataStart + +len[1] : -1
    if (dataEnd < 0 || src.slice(dataEnd, dataEnd + 12).indexOf('endstream') < 0) {
      dataEnd = src.indexOf('endstream', dataStart)
      if (dataEnd < 0) continue
      while (dataEnd > dataStart && (src[dataEnd - 1] === '\n' || src[dataEnd - 1] === '\r')) dataEnd--
    }
    objRe.lastIndex = dataEnd
    const data = pdf.subarray(dataStart, dataEnd)

    const width = num(dict, 'Width'), height = num(dict, 'Height')
    if (!width || !height || width < MIN_SIDE || height < MIN_SIDE) continue
    const filters = (/\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(dict) || [, ''])[1].match(/\/\w+/g) || []
    const f = filters.map(x => x.slice(1))
    const bpc = num(dict, 'BitsPerComponent') || (/\/ImageMask\s+true/.test(dict) ? 1 : 8)
    const cs = (/\/ColorSpace\s*(\/\w+|\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(dict) || [, ''])[1]

    try {
      if (f.length === 1 && f[0] === 'DCTDecode' || (f.length === 2 && f[0] === 'FlateDecode' && f[1] === 'DCTDecode')) {
        const jpeg = f.length === 2 ? zlib.inflateSync(data) : data
        images.push({ buffer: Buffer.from(jpeg), type: 'jpeg', width, height })
        continue
      }
      if (f.length === 1 && f[0] === 'FlateDecode' && (bpc === 8 || bpc === 1)) {
        if (/Indexed|DeviceN|Separation|Lab/.test(cs)) { skipped.add('indexed/special-colour'); continue }
        const raw = zlib.inflateSync(data)
        const predictor = num(dict, 'Predictor') || 1
        const rowBits = width * bpc
        let channels
        if (bpc === 1) channels = 1
        else {
          const rowBytesP = predictor >= 10 ? 1 : 0
          channels = Math.round(raw.length / height - rowBytesP) / width
          if (![1, 3].includes(channels)) { skipped.add(channels === 4 ? 'CMYK' : 'unknown-colour'); continue }
        }
        const rowBytes = Math.ceil(rowBits * channels / 8)
        const colorType = channels === 3 ? 2 : 0
        let filtered
        if (predictor >= 10) {
          filtered = raw                                   // already PNG-filtered rows
        } else {
          filtered = Buffer.alloc((rowBytes + 1) * height)
          for (let y = 0; y < height; y++) raw.copy(filtered, y * (rowBytes + 1) + 1, y * rowBytes, (y + 1) * rowBytes)
        }
        let png = makePng(width, height, bpc, colorType, zlib.deflateSync(filtered))
        // PDF 1-bit images (and image masks) paint 1 = white unless /Decode [1 0]; PNG 1-bit gray: 1 = white.
        // ImageMask is the reverse (1 = paint, i.e. black) → invert.
        if (bpc === 1 && (/\/ImageMask\s+true/.test(dict) || /\/Decode\s*\[\s*1\s+0\s*\]/.test(dict))) {
          const inv = Buffer.from(filtered)
          for (let y = 0; y < height; y++) for (let i = 1; i <= rowBytes; i++) inv[y * (rowBytes + 1) + i] ^= 0xff
          png = makePng(width, height, 1, 0, zlib.deflateSync(inv))
        }
        images.push({ buffer: png, type: 'png', width, height })
        continue
      }
      skipped.add(f.join('+') || 'uncompressed')
    } catch (e) {
      skipped.add(`unreadable (${e.message})`)
    }
  }
  if (skipped.size) warnings.push(`Some scanned images could not be read for OCR (${[...skipped].join(', ')}) — upload a photo/JPG of those pages`)
  return { images, warnings }
}

module.exports = { extractPdfImages, makePng, crc32 }
