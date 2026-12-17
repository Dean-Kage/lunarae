'use strict';

const router            = require('express').Router();
const verify            = require('../middleware/auth');
const { classifyChunk } = require('./hybridClassifier');
const { getCacheStats } = require('./classificationCache');
const { createJob, updateJob, getJob, listJobs } = require('./jobQueue');
const { getExcise, calculateExcise } = require('../customs-engine/services/exciseService');
const { ZW_VAT_RATE }   = require('../constants');

const CHUNK_SIZE    = 50;
const MAX_WORKERS   = 5;
const QUEUE_THRESHOLD = 1000;

// Quantity of the line expressed in a specific duty's unit, or null when it cannot be known.
// The invoice unit must match: piece counts are never treated as kilograms or litres.
const UNIT_ALIASES = {
  kg: ['kg', 'kgs', 'kilogram', 'kilograms'], l: ['l', 'lt', 'ltr', 'litre', 'litres', 'liter', 'liters'],
  u: ['u', 'unit', 'units', 'pc', 'pcs', 'piece', 'pieces', 'ea', 'each', 'no', 'nos'], pr: ['pr', 'pair', 'pairs'],
  t: ['t', 'tonne', 'tonnes', 'mt'], m2: ['m2', 'sqm'], m3: ['m3', 'cbm'],
};
function specificQuantity(item, per) {
  const p = String(per || '').toLowerCase();
  if (p === 'kg' && Number(item.net_weight_kg) > 0) return Number(item.net_weight_kg);
  if (p === 'l' && Number(item.volume_l) > 0) return Number(item.volume_l);
  const qty = Number(item.qty);
  if (!(qty > 0)) return null;
  const unit = String(item.unit || '').toLowerCase().replace(/\./g, '').trim();
  if (unit && (UNIT_ALIASES[p] || [p]).includes(unit)) return qty;
  if (p === 't' && UNIT_ALIASES.kg.includes(unit)) return qty / 1000;
  return null;
}

// Pricing context sent by the BOE page (from POST /valuation): FOB factor for the invoice's
// Incoterm, freight/insurance shares of FOB, tax clearance status, origin. Missing values add
// nothing (no invented freight): the page shows the valuation warnings instead.
function lineContext(context = {}) {
  const n = (v, d) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
  return {
    freightShare:   Math.max(0, n(context.freightShare, 0)),
    insuranceShare: Math.max(0, n(context.insuranceShare, 0)),
    fobFactor:      Math.max(0, n(context.fobFactor, 1)),
    taxClearance:   context.taxClearance === true || context.taxClearance === false ? context.taxClearance : null,
    origin:         context.origin ? String(context.origin).toUpperCase() : null,
  };
}

// ── Shared per-item calculation ───────────────────────────────────────────────
// Single authoritative formula used by both the synchronous and background paths.
// Any change to customs calculation logic must be made here only.
function buildLineItem(item, cl, { freightShare = 0, insuranceShare = 0, fobFactor = 1, taxClearance = null } = {}) {
  // cl.duty_rate comes from tariff.duty.general, which is a PERCENTAGE (40 = 40%) in every
  // source (tariffEngine, tariff_rules). Line items carry it as a fraction (0.40), like the
  // worksheet recalculation and the BOE page. Without this division duty was 100x too high.
  const duty_rate   = (Number(cl.duty_rate) || 0) / 100;
  // Line FOB = invoice value converted by the consignment's Incoterm (customs/valuation.js);
  // VDP (CIF) is expressed to 2 decimal places before any duty is calculated on it.
  const fob         = (Number(item.value) || 0) * (Number(fobFactor) || 0);
  const cif         = Math.round(fob * (1 + Number(freightShare || 0) + Number(insuranceShare || 0)) * 100) / 100;
  const adValorem   = cif * duty_rate;

  // Specific part of compound / specific duties (SI 203/2022 prints e.g. "40% + US$0.50/L").
  // It is charged only when the line's quantity is in the duty's unit; otherwise the line is
  // flagged instead of silently charging the ad valorem part alone.
  const duty_warnings = [];
  const spec = cl.tariff && cl.tariff.duty && cl.tariff.duty.specific;
  let specific_duty_usd = 0, specific_duty_pending = false, alternative_applied = null;
  if (spec && (spec.kind === 'compound' || spec.kind === 'specific')) {
    const units = specificQuantity(item, spec.per);
    if (units != null) {
      specific_duty_usd = units * Number(spec.amount_usd || 0);
    } else {
      specific_duty_pending = true;
      duty_warnings.push(`Plus US$${spec.amount_usd}/${spec.per} not yet charged: enter the quantity in ${spec.per}`);
    }
  } else if (spec && spec.kind === 'alternative') {
    // "40% or US$0.50/L": the rate giving the HIGHER duty applies (ZITA 2026 Lesson 2, slide 29).
    const units = specificQuantity(item, spec.per);
    if (units != null) {
      const specificAlt = units * Number(spec.amount_usd || 0);
      if (specificAlt > adValorem) { specific_duty_usd = specificAlt; alternative_applied = 'specific'; }
      else alternative_applied = 'ad_valorem';
    } else {
      specific_duty_pending = true;
      duty_warnings.push(`Tariff prints "${+(duty_rate * 100).toFixed(4)}% or US$${spec.amount_usd}/${spec.per}" (the higher applies): enter the quantity in ${spec.per} — only the ${+(duty_rate * 100).toFixed(4)}% is charged until then`);
    }
  }
  // Alternative: the specific amount replaces the ad valorem one when it is higher.
  const duty        = alternative_applied === 'specific' ? specific_duty_usd : adValorem + specific_duty_usd;
  const dutySrc     = (cl.tariff && cl.tariff.duty && cl.tariff.duty.source) || null;
  if (dutySrc && dutySrc.needsReview) duty_warnings.push(dutySrc.reviewReason || 'Tariff rate needs checking against the printed tariff');
  // Excise (D7): the tariff book prints "+ Excise" but not the excise rate; Lunarae's excise
  // schedule (exciseService) is not sourced to a supplied instrument. Any mismatch → review.
  let excise_review = false;
  {
    const er = getExcise(cl.hs_code || item.hs || '');
    const bookPrinted = !!(cl.tariff && cl.tariff.duty && cl.tariff.duty.source && cl.tariff.duty.source.instrument);
    const bookExcise  = !!(cl.tariff && cl.tariff.excise && cl.tariff.excise.applicable);
    if (bookExcise && !(er > 0)) {
      excise_review = true;
      duty_warnings.push('Tariff line carries Excise; excise rate not held by Lunarae for this code — excise not included');
    } else if (bookPrinted && !bookExcise && er > 0) {
      excise_review = true;
      duty_warnings.push(`Excise ${er}% charged from Lunarae's excise schedule, but the tariff line does not print "+ Excise" — confirm`);
    }
  }

  // Zimbabwe VAT: use tariff-provided rate when available; fall back to ZW_VAT_RATE
  const vatRate     = cl.tariff?.vat?.applicable ? (cl.tariff.vat.rate ?? ZW_VAT_RATE) / 100 : 0;
  const hsCode      = cl.hs_code || item.hs || '00000000';

  // Excise duty (on CIF + duty base)
  const excise_rate = getExcise(hsCode) / 100;
  const excise_usd  = excise_rate > 0 ? calculateExcise(hsCode, cif, duty) : 0;

  // Surtax on VDP at the schedule rate (SI 112/2012, SI 50A/2025; customs/surtaxEngine.js)
  const surtaxRate  = cl.surtax?.surtaxApplicable ? (cl.surtax.surtaxRate || 0) / 100 : 0;
  const surtax      = cif * surtaxRate;
  // VAT base (VTP) = VDP + duty + excise — surtax excluded (owner decision 2026-12-14; customs/vatRule.js)
  const vatBaseUsd  = require('../customs/vatRule').vatBase({ cif, duty, excise: excise_usd });
  const vat         = vatBaseUsd * vatRate;

  // Levies over and above duty/VAT/surtax (customs/levies.js) — not in the VAT base
  const levies      = require('../customs/levies');
  const qtyUnits    = Number(item.qty) > 0 ? Number(item.qty) : 1;
  const surcharge   = levies.vehicleSurcharge({ hsCode: cl.hs_code || item.hs || '', unitFob: fob / qtyUnits, vdp: cif });
  const presumptive = levies.presumptiveTax({ vdp: cif, taxClearance });
  const currency    = levies.dutyCurrency({ hsCode: cl.hs_code || item.hs || '', duty, foreignCurrencyDuty: (cl.licences || {}).foreignCurrencyDuty });

  const cbca_req = cl.cbca_required    || false;
  const lic_req  = cl.licence_required || false;
  // Controls from the SIs (component 4 / D8): prohibitions, likely licences, possible suspensions
  const L = cl.licences || {};
  const prohibitions        = L.prohibitions || [];
  const isProhibited        = !!L.prohibited || prohibitions.some(p => p.status === 'prohibited' || p.status === 'prohibited_unless_permit');
  const licence_likely      = !lic_req && !!L.importLicenceLikely;
  const control_warnings    = [...(L.warnings || [])];
  control_warnings.push(...((cl.surtax && cl.surtax.warnings) || []));
  if (surcharge.warning)   control_warnings.push(surcharge.warning);
  if (presumptive.warning) control_warnings.push(presumptive.warning);
  if (currency)            control_warnings.push(currency.warning);
  const possible_suspensions = (L.suspensions || []).map(x => ({ id: x.id, basis: x.basis, effective_rate_pct: x.effective_rate_pct, condition: x.condition, applied: false }));
  const flagged = licence_likely || prohibitions.some(p => p.status === 'check');
  const compliance_status = isProhibited          ? 'PROHIBITED'
                          : cbca_req && lic_req ? 'CBCA+LICENCE'
                          : cbca_req            ? 'CBCA_REQUIRED'
                          : lic_req             ? 'LICENCE_REQUIRED'
                          : flagged             ? 'FLAGGED'
                          : 'CLEAR';

  return {
    line_no:               item.no,
    description:           item.desc,
    hs_code:               hsCode,
    hs_description:        cl.hs_description
                             || cl.tariff?.description
                             || cl.tariff?.heading?.description
                             || '',
    quantity:              item.qty || 1,
    unit:                  item.unit || null,
    unit_value_usd:        item.qty ? +(fob / item.qty).toFixed(4) : 0,
    fob_value_usd:         +fob.toFixed(2),
    cif_value_usd:         +cif.toFixed(2),
    duty_rate,
    customs_duty_usd:      +duty.toFixed(2),
    ad_valorem_duty_usd:   +adValorem.toFixed(2),
    specific_duty_usd:     +specific_duty_usd.toFixed(2),
    specific_duty_pending,
    alternative_applied,
    duty_basis:            cl.tariff && cl.tariff.duty
                             ? { kind: cl.tariff.duty.type, expr: cl.tariff.duty.original, specific: spec || null }
                             : null,
    duty_source:           dutySrc,
    duty_warnings,
    excise_rate:           +excise_rate.toFixed(4),
    excise_usd:            +excise_usd.toFixed(2),
    vat_rate:              +vatRate.toFixed(4),
    vat_base_usd:          +vatBaseUsd.toFixed(2),
    vat_usd:               +vat.toFixed(2),
    surtax_rate:           +surtaxRate.toFixed(4),
    surtax_usd:            +surtax.toFixed(2),
    surtax_basis:          (cl.surtax && cl.surtax.basis) || null,
    vehicle_surcharge_rate: surcharge.rate,
    vehicle_surcharge_usd: +surcharge.amount.toFixed(2),
    presumptive_tax_usd:   +presumptive.amount.toFixed(2),
    presumptive_tax_rate:  +(presumptive.rate || 0).toFixed(4),
    duty_forex_usd:        currency ? +currency.forex.toFixed(2) : null,
    duty_local_currency_usd: currency ? +currency.local.toFixed(2) : null,
    duty_currency_basis:   currency ? currency.basis : null,
    total_duty_usd:        +(duty + excise_usd + vat + surtax + surcharge.amount + presumptive.amount).toFixed(2),
    cbca_required:         cbca_req,
    import_licence_required: lic_req,
    import_licence_likely: licence_likely,
    licence_basis:         L.licenceSource ? { source: L.licenceSource, page: L.licencePage || null, authority: L.issuingAuthority || null, fee: L.licenceFee || null } : null,
    other_permits:         L.otherPermits || [],
    prohibited:            isProhibited,
    prohibitions,
    possible_suspensions,
    control_warnings,
    compliance_status,
    confidence:            cl.confidence    ?? null,   // never invented: null when no classifier score
    review_required:       !!(cl.reviewRequired || specific_duty_pending || (dutySrc && dutySrc.needsReview) || excise_review || isProhibited || flagged || L.reviewRequired
                              || (cl.surtax && cl.surtax.reviewRequired) || surcharge.review || (currency && currency.review)),
    permit_notes:          [...prohibitions.map(p => `${p.basis}: ${p.detail}`), ...(L.otherPermits || []).map(o => `${o.authority} permit (${o.source})`)].join('; '),
    // AI enrichment fields (present when AI was called)
    ai_hs_code:            cl.ai_hs_code            || null,
    ai_reasoning:          cl.ai_reasoning           || null,
    ai_confidence:         cl.ai_confidence          ?? null,
    composite_confidence:  cl.composite_confidence   ?? null,
    classification_reasoning: cl.reasoning           || null,
    classification_reasons:   cl.reasons             || [],
    classification_evidence:  cl.evidence            || {},
    alternatives:             cl.alternatives        || [],
    static_candidates:        cl.static_candidates   || [],
    ai_source:                cl.ai_source           || null,
    ai_matches_static:        cl.ai_matches_static   ?? null,
    regulatory_flags:         cl.regulatory_flags    || {},
    original_ai_hs:           cl.ai_hs_code          || cl.hs_code || null,
    approved_hs:              item.approved_hs       || null,
    review_status:            item.review_status     || (cl.reviewRequired ? 'pending_review' : 'unreviewed'),
    reviewer:                 item.reviewer          || null,
    reviewed_at:              item.reviewed_at       || null,
    // P2-B: link back to the classification_reviews row so the apply-review
    // endpoint can propagate approved HS codes to this specific line item.
    classification_review_id: cl.classification_review_id || null,
    _source:               cl.fromCache ? 'cache' : (cl.source || 'engine'),
  };
}

// ── Line priced for a given (e.g. reviewer-approved) HS code (D5) ─────────────
// Rates and controls are looked up for THIS code and this line's value, so approving a
// new code on the BOE page can never leave the old code's duty/VAT/controls behind.
async function priceLineForCode(item, hsCode, ctx = {}) {
  const { lookupRules } = require('../customs/customsDecisionEngine');
  const fobValue = (Number(item.value) || 0) * (ctx.fobFactor ?? 1) || undefined;
  const rules = await lookupRules(hsCode, { fobValue, description: item.desc, item, origin: ctx.origin });
  const { tariff = {}, licences = {}, cbca = {}, surtax = {} } = rules;
  const cl = {
    hs_code: hsCode, duty_rate: tariff.duty?.general ?? null,
    cbca_required: !!cbca.triggered, licence_required: !!licences.importLicenceRequired,
    tariff, licences, cbca, surtax, hs_description: tariff.description || '',
    confidence: null, source: 'reviewer_approved',
  };
  if (!tariff.found) cl.reviewRequired = true;
  return buildLineItem(item, cl, ctx);
}

// Placeholder for an item whose classification batch failed (D6): kept on the BOE,
// flagged, never silently dropped.
function unclassifiedLine(item, reason) {
  const fob = Number(item.value) || 0;
  return {
    line_no: item.no, description: item.desc, hs_code: item.hs || '', hs_description: '',
    quantity: item.qty || 1, unit_value_usd: item.qty ? +(fob / item.qty).toFixed(4) : 0,
    fob_value_usd: +fob.toFixed(2), cif_value_usd: 0, duty_rate: 0, customs_duty_usd: 0,
    ad_valorem_duty_usd: 0, specific_duty_usd: 0, excise_rate: 0, excise_usd: 0, vat_base_usd: 0,
    vat_usd: 0, surtax_usd: 0, vehicle_surcharge_usd: 0, presumptive_tax_usd: 0, total_duty_usd: 0, cbca_required: false, import_licence_required: false,
    compliance_status: 'FLAGGED', confidence: null, review_required: true, unclassified: true,
    duty_warnings: [`NOT CLASSIFIED: ${reason}. Duty and taxes for this line are not included in the totals.`],
    control_warnings: [], prohibitions: [], possible_suspensions: [], permit_notes: '',
  };
}

// ── POST /api/process/detect-incoterm ────────────────────────────────────────
// Body: { text } → { incoterm, confidence, match, candidates, ambiguous, source }. No guess: when
// incoterm is null the BOE page asks the user.
router.post('/detect-incoterm', verify, (req, res) => {
  try {
    const text = String((req.body || {}).text || '').slice(0, 500000);
    return res.json(require('../customs/valuation').detectIncoterm(text));
  } catch (err) {
    console.error('[process/detect-incoterm]', err.message);
    return res.status(500).json({ error: 'Incoterm detection failed' });
  }
});

// ── POST /api/process/invoice-header ─────────────────────────────────────────
// Body: { text } → { incoterm: <detect-incoterm result>, parties: { exporter, importer }, route: <suggestion|null> }.
// Read when an invoice is loaded so the BOE page can show them before classification. Local only.
router.post('/invoice-header', verify, (req, res) => {
  try {
    const text = String((req.body || {}).text || '').slice(0, 500000);
    const incoterm = require('../customs/valuation').detectIncoterm(text);
    return res.json({
      incoterm,
      parties:  require('../invoice/parties').extractParties(text),
      route:    require('../customs/entryRoute').suggestRoute(text, { incotermMatch: incoterm && incoterm.match }),
    });
  } catch (err) {
    console.error('[process/invoice-header]', err.message);
    return res.status(500).json({ error: 'Invoice header detection failed' });
  }
});

// ── GET /api/process/tariff-meta ─────────────────────────────────────────────
// Which tariff book the rates come from: { title, as_of, instruments: [name] }. Read-only; lets the
// BOE workspace show the tariff source and its effective date next to the rates.
router.get('/tariff-meta', verify, (req, res) => {
  try {
    const m = require('../customs/tariffSource').meta() || null;
    if (!m) return res.json({ title: null, as_of: null, instruments: [] });
    return res.json({
      title: m.title || null,
      as_of: m.as_of || null,
      instruments: (m.instruments || []).map(i => i.instrument).filter(Boolean),
    });
  } catch (err) {
    console.error('[process/tariff-meta]', err.message);
    return res.status(500).json({ error: 'Tariff details unavailable' });
  }
});

// ── POST /api/process/valuation ──────────────────────────────────────────────
// Customs value for the consignment (customs/valuation.js). Body: { invoiceTotal, incoterm, mode,
// origin, chargesToOnBoard, invoiceFreight, transportDocFreight, insurance, postImportationCosts,
// dutiesInPrice }. Returns fob/freight/insurance/vdp, fobFactor + shares for line pricing, warnings.
router.post('/valuation', verify, (req, res) => {
  try {
    return res.json(require('../customs/valuation').deriveValuation(req.body || {}));
  } catch (err) {
    console.error('[process/valuation]', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/process/reprice-items ──────────────────────────────────────────
// Body: { items: [{ no, desc, qty, value, unit, hs, ... }], context: { freightShare, insuranceShare } }
// Each item is priced for its own `hs` (no classification).
router.post('/reprice-items', verify, async (req, res) => {
  const { items, context = {} } = req.body;
  if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'items array is required' });
  if (items.length > CHUNK_SIZE) return res.status(400).json({ error: `Max ${CHUNK_SIZE} items per request` });
  if (items.some(it => String(it.hs || '').replace(/\D/g, '').length !== 8)) return res.status(400).json({ error: 'every item needs an 8-digit hs code' });
  try {
    const ctx = lineContext(context);
    const line_items = [];
    for (const it of items) line_items.push(await priceLineForCode(it, String(it.hs).replace(/\D/g, ''), ctx));
    return res.json({ line_items });
  } catch (err) {
    console.error('[process/reprice-items]', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/process/classify-items ─────────────────────────────────────────
// Hybrid classification for a single chunk (≤50 items).
// Called by the frontend parallel runner.
router.post('/classify-items', verify, async (req, res) => {
  const { items, context = {} } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'items array is required' });
  }
  if (items.length > CHUNK_SIZE) {
    return res.status(400).json({ error: `Max ${CHUNK_SIZE} items per request — split into smaller chunks` });
  }

  try {
    const ctx = lineContext(context);
    const classified = await classifyChunk(items, 10, { companyId: req.user.company_id || null, origin: ctx.origin, fobFactor: ctx.fobFactor });

    const line_items = items.map((item, i) =>
      buildLineItem(item, classified[i] || {}, ctx)
    );

    return res.json({ line_items });

  } catch (err) {
    console.error('[process/classify-items]', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/process/queue ───────────────────────────────────────────────────
// Submit a large invoice (>QUEUE_THRESHOLD items) for async background processing.
router.post('/queue', verify, async (req, res) => {
  const { items, context = {} } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'items array is required' });
  }

  const { company_id, id: user_id } = req.user;
  try {
    const jobId = await createJob({
      companyId:   company_id,
      userId:      user_id,
      totalItems:  items.length,
      contextJson: { items, context },
    });

    // Kick off background processing — fire-and-forget
    processJobAsync(jobId, items, context, company_id).catch(e =>
      console.error(`[jobQueue] Job ${jobId} error:`, e.message)
    );

    return res.json({ jobId, status: 'queued', total_items: items.length });

  } catch (err) {
    console.error('[process/queue]', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/process/jobs/:id ─────────────────────────────────────────────────
router.get('/jobs/:id', verify, async (req, res) => {
  try {
    const job = await getJob(req.params.id);
    if (!job)                             return res.status(404).json({ error: 'Job not found' });
    if (job.company_id !== req.user.company_id) return res.status(403).json({ error: 'Forbidden' });
    return res.json({ job });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/process/jobs ─────────────────────────────────────────────────────
router.get('/jobs', verify, async (req, res) => {
  try {
    const jobs = await listJobs(req.user.company_id);
    return res.json({ jobs });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/process/cache/stats ──────────────────────────────────────────────
router.get('/cache/stats', verify, async (req, res) => {
  try {
    const stats = await getCacheStats();
    return res.json({ stats });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── Background job runner ─────────────────────────────────────────────────────
async function processJobAsync(jobId, items, context, companyId = null) {
  await updateJob(jobId, { status: 'processing' });

  const chunks = [];
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    chunks.push(items.slice(i, i + CHUNK_SIZE));
  }

  const ctx = lineContext(context);

  const allItems    = [];
  const failedChunks = [];
  let   processed   = 0;

  for (let wave = 0; wave < chunks.length; wave += MAX_WORKERS) {
    const waveChunks = chunks.slice(wave, wave + MAX_WORKERS);

    const waveResults = await Promise.allSettled(
      waveChunks.map(chunk => classifyChunk(chunk, 10, { companyId, origin: ctx.origin, fobFactor: ctx.fobFactor }))
    );

    for (let wi = 0; wi < waveResults.length; wi++) {
      const r         = waveResults[wi];
      const chunkIdx  = wave + wi;
      const chunk     = waveChunks[wi];

      if (r.status === 'fulfilled') {
        r.value.forEach((cl, ii) => {
          allItems.push(buildLineItem(chunk[ii], cl, ctx));
        });
        processed += chunk.length;
      } else {
        failedChunks.push(chunkIdx);
        console.warn(`[jobQueue] chunk ${chunkIdx} failed:`, r.reason?.message);
        chunk.forEach(item => allItems.push(unclassifiedLine(item, `batch ${chunkIdx + 1} failed (${r.reason?.message || 'error'})`)));
      }
    }

    await updateJob(jobId, { processedItems: processed, failedChunks });
  }

  const status = failedChunks.length === 0 ? 'done' : 'partial';
  await updateJob(jobId, {
    status,
    processedItems: processed,
    failedChunks,
    resultJson: { line_items: allItems },
  });
  console.log(`[jobQueue] Job ${jobId} ${status}: ${processed} items, ${failedChunks.length} failed chunks`);
}

module.exports = router;
module.exports.buildLineItem = buildLineItem;   // exported for regression tests
module.exports.priceLineForCode = priceLineForCode;
module.exports.unclassifiedLine = unclassifiedLine;
