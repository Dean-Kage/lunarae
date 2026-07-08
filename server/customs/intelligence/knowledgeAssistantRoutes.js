'use strict';

const router = require('express').Router();
const db     = require('../../db');
const verify = require('../../middleware/auth');
const axios  = require('axios');

const CONTEXT_CHUNKS = 8;

async function safeQuery(sql, args) {
  try { const [r] = await db.query(sql, args || []); return r; } catch { return []; }
}

// Build rich context from all intelligence tables for a given question
async function buildContext(question) {
  const parts = [];

  // 1. Full-text search knowledge chunks
  const chunks = await safeQuery(
    `SELECT kc.chunk_text, kd.title, kd.document_type
     FROM knowledge_chunks kc JOIN knowledge_documents kd ON kd.id = kc.document_id
     WHERE kd.is_current = 1 AND MATCH(kc.chunk_text) AGAINST(? IN NATURAL LANGUAGE MODE)
     LIMIT ?`,
    [question, CONTEXT_CHUNKS]
  );
  if (chunks.length > 0) {
    parts.push('=== KNOWLEDGE BASE DOCUMENTS ===');
    chunks.forEach(c => parts.push(`[${c.document_type}: ${c.title}]\n${c.chunk_text}`));
  }

  // 2. Tariff rules — extract any HS codes mentioned in question
  const hsMentioned = question.match(/\b\d{6,10}\b/g) || [];
  if (hsMentioned.length > 0) {
    const placeholders = hsMentioned.map(() => '?').join(',');
    const tariffs = await safeQuery(
      `SELECT hs_code, description, duty_rate, vat_rate, surtax_rate, cbca_required, licence_required
       FROM tariff_rules WHERE hs_code IN (${placeholders}) AND status = 'active'`,
      hsMentioned
    );
    if (tariffs.length > 0) {
      parts.push('=== TARIFF RULES ===');
      tariffs.forEach(t => parts.push(
        `HS ${t.hs_code}: ${t.description || 'N/A'} — Duty: ${t.duty_rate}%, VAT: ${t.vat_rate}%, Surtax: ${t.surtax_rate}%, CBCA: ${t.cbca_required ? 'YES' : 'No'}, Licence: ${t.licence_required ? 'YES' : 'No'}`
      ));
    }
    const licences = await safeQuery(
      `SELECT hs_code, licence_name, issuing_authority FROM licence_rules WHERE hs_code IN (${placeholders}) AND status = 'active'`,
      hsMentioned
    );
    if (licences.length > 0) {
      parts.push('=== LICENCE RULES ===');
      licences.forEach(l => parts.push(`HS ${l.hs_code}: Requires ${l.licence_name} from ${l.issuing_authority}`));
    }
    const cbca = await safeQuery(
      `SELECT hs_code, description FROM cbca_rules WHERE hs_code IN (${placeholders}) AND status = 'active'`,
      hsMentioned
    );
    if (cbca.length > 0) {
      parts.push('=== CBCA RULES ===');
      cbca.forEach(c => parts.push(`HS ${c.hs_code}: CBCA required — ${c.description || ''}`));
    }
  }

  // 3. Recent published SIs
  const sis = await safeQuery(
    `SELECT si_number, title, effective_date, summary FROM statutory_instruments
     WHERE status = 'published' ORDER BY effective_date DESC LIMIT 5`
  );
  if (sis.length > 0) {
    parts.push('=== RECENT STATUTORY INSTRUMENTS ===');
    sis.forEach(s => parts.push(`${s.si_number} (${s.effective_date}): ${s.title}\n${s.summary || ''}`));
  }

  // 4. Learned classifications
  const learned = await safeQuery(
    `SELECT description_pattern, hs_code, confidence FROM learned_classifications
     WHERE status IN ('active','promoted') AND confidence >= 80 LIMIT 10`
  );
  if (learned.length > 0) {
    parts.push('=== LEARNED CLASSIFICATIONS ===');
    learned.forEach(l => parts.push(`"${l.description_pattern}" → HS ${l.hs_code} (${l.confidence}% confidence)`));
  }

  return parts.join('\n\n');
}

// POST /api/customs/intelligence/assistant/ask
router.post('/ask', verify, async (req, res) => {
  const { question } = req.body;
  if (!question || !question.trim()) {
    return res.status(400).json({ error: 'question is required' });
  }

  try {
    const context = await buildContext(question.trim());

    const systemPrompt = `You are Lunarae AI, a Zimbabwe Customs Intelligence Assistant.
You answer questions about Zimbabwe customs duties, tariffs, import licences, CBCA requirements, and statutory instruments.
You ONLY use the knowledge provided in the context below. Do not use general internet knowledge.
If the answer is not in the context, say "I don't have that information in the current knowledge base."
Be concise, accurate, and professional. Format your answer clearly.

CONTEXT:
${context}`;

    const response = await axios.post(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        model: 'openrouter/auto',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user',   content: question.trim() },
        ],
        temperature: 0.1,
        max_tokens:  1500,
      },
      {
        headers: {
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.SITE_URL || 'https://lunaraeai.inka.co.zw',
          'X-Title': 'Lunarae Customs Assistant',
        },
        timeout: 60000,
      }
    );

    const answer = response.data.choices[0].message.content;
    return res.json({ answer, context_used: context.length > 0 });

  } catch (err) {
    console.error('[knowledgeAssistant]', err.response?.data || err.message);
    return res.status(500).json({ error: err.response?.data?.error || err.message });
  }
});

// GET /api/customs/intelligence/assistant/suggestions
// Quick question suggestions based on recent data
router.get('/suggestions', verify, async (req, res) => {
  try {
    const [tariffs] = await db.query('SELECT hs_code FROM tariff_rules WHERE status="active" ORDER BY updated_at DESC LIMIT 3').catch(() => [[]]);
    const suggestions = [
      'What changed in customs this month?',
      'Which HS codes require CBCA clearance?',
      'Show all products requiring import licences',
      'What are the cosmetics import requirements?',
      'Which statutory instrument changed alcohol duties?',
    ];
    if (tariffs && tariffs.length > 0) {
      suggestions.unshift(`What is the duty rate for HS ${tariffs[0].hs_code}?`);
    }
    return res.json({ data: suggestions.slice(0, 6) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
