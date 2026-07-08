'use strict'

const axios = require('axios')
const { canonicalizeRow, rejectionReason, calcCoverage } = require('./shared')

function empty(reason) {
  return {
    rows: [], rejectedRows: [], parserName: 'ai_assisted', parsedBy: 'ai_assisted',
    confidence: 0, parseConfidence: 0, coverage: 0, stats: { skipped: reason },
  }
}

function parseJson(content) {
  const clean = String(content || '').replace(/```(?:json)?|```/gi, '').trim()
  const start = clean.indexOf('{')
  const end = clean.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  return JSON.parse(clean.slice(start, end + 1))
}

async function parse(text) {
  if (!process.env.OPENROUTER_API_KEY) return empty('OPENROUTER_API_KEY is not configured')
  if (!String(text || '').trim()) return empty('No extracted text')

  try {
    const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
      model: 'openrouter/auto',
      temperature: 0,
      max_tokens: 6000,
      messages: [
        {
          role: 'system',
          content: 'Extract commercial invoice product rows. Ignore headers, addresses, parties, bank data, dates, subtotals and totals. Return JSON only: {"rows":[{"description":"","quantity":1,"unit_price":null,"total_value":0,"hs_code":null,"confidence":0}]}. Confidence is 0-100. Never invent a value.',
        },
        { role: 'user', content: String(text).slice(0, 60000) },
      ],
    }, {
      headers: {
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.SITE_URL || 'https://lunaraeai.inka.co.zw',
        'X-Title': 'Lunarae Invoice Ingestion',
      },
      timeout: 120000,
    })

    const payload = parseJson(response.data?.choices?.[0]?.message?.content)
    const accepted = []
    const rejectedRows = []
    for (const [index, candidate] of (payload?.rows || []).entries()) {
      const row = canonicalizeRow({ ...candidate, rawLine: candidate.description || '' }, index)
      const reason = rejectionReason(row)
      if (reason) rejectedRows.push({ rawLine: row.rawLine, description: row.description, reason })
      else accepted.push({ ...row, no: accepted.length + 1 })
    }
    const confidence = accepted.length
      ? Math.round(accepted.reduce((sum, row) => sum + row.confidence, 0) / accepted.length)
      : 0
    return {
      rows: accepted, rejectedRows, parserName: 'ai_assisted', parsedBy: 'ai_assisted',
      confidence, parseConfidence: confidence, coverage: calcCoverage(accepted),
      stats: { attempted: payload?.rows?.length || 0, extracted: accepted.length },
    }
  } catch (error) {
    return empty(`AI fallback failed: ${error.message}`)
  }
}

module.exports = { parse }
