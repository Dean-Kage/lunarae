'use strict';
/**
 * Customs value (VDP) for a consignment — Customs and Excise Act s2 definitions as taught in
 * ZITA 2026 Customs & Excise Lesson 2 (slides 17–22):
 *
 *   VDP  = cost (FOB) + freight + insurance, to the point of importation into Zimbabwe
 *   FOB  = selling price − discounts + charges and expenses until on board for export
 *          (documentation, transport to point of export, packing, wharfage, commissions…)
 *
 * The invoice price is converted to FOB according to its Incoterm (slide 13: "charges to be
 * added or subtracted from the invoice value … depend on the incoterm on the invoice").
 *
 * Freight when not given (slide 19):  15% of FOB by air (covers insurance and freight);
 *   5% of FOB from Botswana, South Africa, Lesotho, Eswatini, Mozambique, Zambia, Namibia, Malawi;
 *   7.5% of FOB from the rest of Africa.
 * Insurance when not given (slide 20):  1% of FOB by road or rail.
 * Sea and overseas goods (owner instruction, 14 Dec 2026): freight 15% of FOB and insurance 1% of FOB
 *   when not given — "overseas" = origin outside Africa (any mode other than air, which has its own rule).
 *
 * Owner rules (2026-12-14):
 *   - Air: take the higher of the invoice freight and the air waybill freight, then the lower of
 *     that and 15% of FOB.
 *   - Other modes: use the freight and insurance shown on the documents when given.
 *
 * Pure function: no I/O. Warnings carry a level (HIGH blocks "ready to register" on the BOE page).
 */

const SOURCE = 'ZITA 2026 Customs & Excise Lesson 2 (C&E Act s2); owner rules 2026-12-14';

const AIR_RATE = 0.15, SADC_RATE = 0.05, AFRICA_RATE = 0.075, ROAD_RAIL_INSURANCE = 0.01;
const SEA_OVERSEAS_RATE = 0.15, SEA_OVERSEAS_INSURANCE = 0.01;
const SADC_NEIGHBOURS = ['BW', 'ZA', 'LS', 'SZ', 'MZ', 'ZM', 'NA', 'MW'];
const AFRICA = [
  'DZ', 'AO', 'BJ', 'BW', 'BF', 'BI', 'CV', 'CM', 'CF', 'TD', 'KM', 'CG', 'CD', 'CI', 'DJ', 'EG', 'GQ', 'ER',
  'SZ', 'ET', 'GA', 'GM', 'GH', 'GN', 'GW', 'KE', 'LS', 'LR', 'LY', 'MG', 'MW', 'ML', 'MR', 'MU', 'MA', 'MZ',
  'NA', 'NE', 'NG', 'RW', 'ST', 'SN', 'SC', 'SL', 'SO', 'ZA', 'SS', 'SD', 'TZ', 'TG', 'TN', 'UG', 'ZM', 'EH',
];

/**
 * What the invoice price already contains, per Incoterm (Incoterms® 2020, as described in the lesson).
 *   preBoard: seller's price stops before goods are on board → add charges to on-board
 *   freight / insurance: main carriage / insurance to destination included in the price
 *   beyondBorder: seller delivers to a named place, possibly inside Zimbabwe
 *   duties: price includes Zimbabwe duties and taxes
 */
const INCOTERMS = {
  EXW: { preBoard: true,  freight: false, insurance: false, beyondBorder: false, duties: false, label: 'Ex Works' },
  FCA: { preBoard: true,  freight: false, insurance: false, beyondBorder: false, duties: false, label: 'Free Carrier' },
  FAS: { preBoard: true,  freight: false, insurance: false, beyondBorder: false, duties: false, label: 'Free Alongside Ship' },
  FOB: { preBoard: false, freight: false, insurance: false, beyondBorder: false, duties: false, label: 'Free on Board' },
  CFR: { preBoard: false, freight: true,  insurance: false, beyondBorder: false, duties: false, label: 'Cost and Freight' },
  CPT: { preBoard: false, freight: true,  insurance: false, beyondBorder: false, duties: false, label: 'Carriage Paid To' },
  CIF: { preBoard: false, freight: true,  insurance: true,  beyondBorder: false, duties: false, label: 'Cost, Insurance and Freight' },
  CIP: { preBoard: false, freight: true,  insurance: true,  beyondBorder: false, duties: false, label: 'Carriage and Insurance Paid To' },
  DAP: { preBoard: false, freight: true,  insurance: true,  beyondBorder: true,  duties: false, label: 'Delivered at Place' },
  DPU: { preBoard: false, freight: true,  insurance: true,  beyondBorder: true,  duties: false, label: 'Delivered at Place Unloaded' },
  DDP: { preBoard: false, freight: true,  insurance: true,  beyondBorder: true,  duties: true,  label: 'Delivered Duty Paid' },
};

const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
/** A document amount: null when left blank, otherwise a non-negative number. */
function amount(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function normMode(m) {
  const s = String(m || '').toLowerCase();
  return s.startsWith('air') ? 'air' : s.startsWith('sea') ? 'sea' : s.startsWith('rail') ? 'rail' : s.startsWith('road') ? 'road' : null;
}

/**
 * @param {object} p
 * @param {number} p.invoiceTotal          sum of the invoice line values (in the invoice's Incoterm)
 * @param {string} [p.incoterm]            EXW…DDP (blank → treated as FOB, with a warning)
 * @param {string} [p.mode]                Road | Air | Sea | Rail
 * @param {string} [p.origin]              ISO-2 country the goods are coming from
 * @param {*} [p.chargesToOnBoard]         EXW/FCA/FAS: packing, loading, export docs, transport to port…
 * @param {*} [p.invoiceFreight]           freight shown on the invoice
 * @param {*} [p.transportDocFreight]      freight on the air waybill / bill of lading / road manifest
 * @param {*} [p.insurance]                insurance premium (not the sum insured)
 * @param {*} [p.postImportationCosts]     D-terms: transport/charges inside Zimbabwe after the point of entry
 * @param {*} [p.dutiesInPrice]            DDP: Zimbabwe duties and taxes included in the price
 */
function deriveValuation(p = {}) {
  const warnings = [];
  const warn = (level, field, text) => warnings.push({ level, field, text });
  const invoiceTotal = Math.max(0, Number(p.invoiceTotal) || 0);
  const mode = normMode(p.mode);
  const origin = String(p.origin || '').trim().toUpperCase() || null;

  let incoterm = String(p.incoterm || '').trim().toUpperCase();
  if (!INCOTERMS[incoterm]) {
    if (incoterm) warn('HIGH', 'incoterm', `Unknown Incoterm "${p.incoterm}" — invoice value treated as FOB`);
    else warn('MEDIUM', 'incoterm', 'Incoterm not entered — invoice value treated as FOB; select the Incoterm printed on the invoice');
    incoterm = 'FOB';
  }
  const T = INCOTERMS[incoterm];

  const toOnBoard = amount(p.chargesToOnBoard);
  const invFreight = amount(p.invoiceFreight);
  const docFreight = amount(p.transportDocFreight);
  const insGiven = amount(p.insurance);
  const post = amount(p.postImportationCosts);
  const duties = amount(p.dutiesInPrice);

  // Freight shown on the documents
  let shownFreight = null, shownFrom = null;
  if (invFreight != null || docFreight != null) {
    if (mode === 'air') {
      shownFreight = Math.max(invFreight ?? 0, docFreight ?? 0);
      shownFrom = invFreight != null && docFreight != null
        ? `higher of invoice (${r2(invFreight)}) and air waybill (${r2(docFreight)})`
        : invFreight != null ? 'invoice' : 'air waybill';
    } else if (invFreight != null && docFreight != null && invFreight !== docFreight) {
      shownFreight = Math.max(invFreight, docFreight);
      shownFrom = `higher of invoice (${r2(invFreight)}) and transport document (${r2(docFreight)})`;
      warn('MEDIUM', 'freight', `Invoice freight ${r2(invFreight)} and transport-document freight ${r2(docFreight)} differ — the higher is used; confirm`);
    } else {
      shownFreight = invFreight ?? docFreight;
      shownFrom = invFreight != null ? 'invoice' : 'transport document';
    }
  }

  // ── 1. Invoice price → FOB ────────────────────────────────────────────────
  let fob = invoiceTotal, fobKnown = true;
  if (T.preBoard) {
    if (toOnBoard != null) fob += toOnBoard;
    else warn(incoterm === 'EXW' ? 'HIGH' : 'MEDIUM', 'chargesToOnBoard',
      `${incoterm}: add the charges until the goods are on board for export (packing, loading, export documentation, transport to the port/border) — none entered`);
  }
  if (T.beyondBorder) {
    if (post != null) fob -= post;
    else warn('MEDIUM', 'postImportationCosts', `${incoterm}: the price may include transport inside Zimbabwe after the point of entry — enter it so it is deducted (VDP stops at the point of importation)`);
  }
  if (T.duties) {
    if (duties != null) fob -= duties;
    else warn('HIGH', 'dutiesInPrice', 'DDP: the price includes Zimbabwe duties and taxes — enter the amount so it is deducted from the customs value');
  }
  let freightInPrice = 0, insuranceInPrice = 0;
  if (T.freight) {
    if (shownFreight != null) freightInPrice = shownFreight;
    else fobKnown = false;
  }
  if (T.insurance && insGiven != null) insuranceInPrice = insGiven;
  else if (T.insurance) fobKnown = false;
  fob -= freightInPrice + insuranceInPrice;
  if (fob < 0) { warn('HIGH', 'fob', 'Deductions exceed the invoice value — check the amounts entered'); fob = 0; }

  // ── 2. Freight ───────────────────────────────────────────────────────────
  let freight = 0, freightSource;
  let insuranceCoveredByAirRate = false;
  if (T.freight && shownFreight == null) {
    freightSource = 'included in price (amount not shown)';
    warn('MEDIUM', 'freight', `${incoterm}: freight is in the price but not shown — the invoice value is used as FOB + freight${mode === 'air' ? '; the 15% air limit cannot be checked' : ''}. Enter the freight amount`);
  } else if (mode === 'air') {
    const cap = fob * AIR_RATE;
    if (shownFreight != null) {
      freight = Math.min(shownFreight, cap);
      freightSource = shownFreight > cap ? `15% of FOB — lower than ${r2(shownFreight)} (${shownFrom})` : shownFrom;
    } else {
      freight = cap; insuranceCoveredByAirRate = true;
      freightSource = '15% of FOB by air (not given; covers freight and insurance)';
      warn('MEDIUM', 'freight', 'Air freight not given — 15% of FOB applied (covers freight and insurance)');
    }
  } else if (shownFreight != null) {
    freight = shownFreight; freightSource = shownFrom;
  } else if (mode === 'sea' || (origin && !AFRICA.includes(origin))) {
    freight = fob * SEA_OVERSEAS_RATE;
    freightSource = `15% of FOB (not given; ${mode === 'sea' ? 'by sea' : 'overseas goods from ' + origin})`;
    warn('MEDIUM', 'freight', `Freight not given — 15% of FOB applied (${mode === 'sea' ? 'sea' : 'overseas goods from ' + origin}); enter the bill of lading freight if available`);
  } else if (origin && SADC_NEIGHBOURS.includes(origin)) {
    freight = fob * SADC_RATE; freightSource = '5% of FOB (not given; from a neighbouring SADC country)';
    warn('MEDIUM', 'freight', `Freight not given — 5% of FOB applied (goods from ${origin})`);
  } else if (origin && AFRICA.includes(origin)) {
    freight = fob * AFRICA_RATE; freightSource = '7.5% of FOB (not given; from the rest of Africa)';
    warn('MEDIUM', 'freight', `Freight not given — 7.5% of FOB applied (goods from ${origin})`);
  } else {
    freightSource = 'missing';
    warn('HIGH', 'freight', origin
      ? `Freight not given and no default applies to goods from ${origin} by ${mode || 'unknown mode'} — enter the freight from the bill of lading / transport invoice`
      : 'Freight not given — select the country the goods come from (5% SADC / 7.5% Africa / 15% overseas) or enter the freight');
  }

  // ── 3. Insurance ─────────────────────────────────────────────────────────
  let insurance = 0, insuranceSource;
  if (T.insurance && insGiven == null) {
    insuranceSource = 'included in price (amount not shown)';
  } else if (insGiven != null) {
    insurance = insGiven; insuranceSource = 'document';
  } else if (insuranceCoveredByAirRate) {
    insuranceSource = 'covered by the 15% air rate';
  } else if (mode === 'road' || mode === 'rail') {
    insurance = fob * ROAD_RAIL_INSURANCE; insuranceSource = '1% of FOB (not given; road/rail)';
    warn('MEDIUM', 'insurance', `Insurance not given — 1% of FOB applied (${mode})`);
  } else if (mode === 'sea' || (mode !== 'air' && origin && !AFRICA.includes(origin))) {
    insurance = fob * SEA_OVERSEAS_INSURANCE;
    insuranceSource = `1% of FOB (not given; ${mode === 'sea' ? 'sea' : 'overseas goods'})`;
    warn('MEDIUM', 'insurance', `Insurance not given — 1% of FOB applied (${mode === 'sea' ? 'sea' : 'overseas goods from ' + origin})`);
  } else {
    insuranceSource = 'missing';
    warn(mode === 'air' ? 'MEDIUM' : 'HIGH', 'insurance', `Insurance not given and no default applies to ${mode || 'this mode of transport'} — enter the premium`);
  }

  if (!fobKnown) warn('MEDIUM', 'fob', 'FOB cannot be separated from freight/insurance — FOB-based limits (air 15%, CBCA US$1,000, vehicle surcharge bands) use an overstated FOB');

  fob = r2(fob); freight = r2(freight); insurance = r2(insurance);
  const vdp = r2(fob + freight + insurance);
  return {
    incoterm, incotermLabel: T.label, mode, origin,
    invoiceTotal: r2(invoiceTotal), fob, freight, insurance, vdp, fobKnown,
    fobFactor: invoiceTotal > 0 ? fob / invoiceTotal : 1,
    freightShare: fob > 0 ? freight / fob : 0,
    insuranceShare: fob > 0 ? insurance / fob : 0,
    sources: { freight: freightSource, insurance: insuranceSource },
    warnings, source: SOURCE,
  };
}

// ── Incoterm detection from invoice text ──────────────────────────────────
// Labelled terms ("Incoterms: CIF Beira", "Delivery terms - FOB Shanghai") win. Otherwise a single
// distinct term found anywhere is used; none or several → the user is asked (never guessed).
const TERM_NAMES = [
  ['Cost,? Insurance (?:and|&) Freight', 'CIF'], ['Carriage (?:and|&) Insurance Paid(?: To)?', 'CIP'],
  ['Delivered at Place Unloaded', 'DPU'], ['Delivered Duty Paid', 'DDP'], ['Delivered Duty Unpaid', 'DAP'],
  ['Delivered at Terminal', 'DPU'], ['Delivered at Place', 'DAP'], ['Carriage Paid To', 'CPT'],
  ['Cost (?:and|&) Freight', 'CFR'], ['Free Alongside Ship', 'FAS'], ['Free on Board', 'FOB'],
  ['Free Carrier', 'FCA'], ['Ex[- ]?Works', 'EXW'],
];
const SYNONYMS = { 'C&F': 'CFR', 'C+F': 'CFR', 'CNF': 'CFR', 'CANDF': 'CFR', DDU: 'DAP', DAT: 'DPU' };
const CODE_RE  = /(?<![A-Za-z0-9])(EXW|FCA|FAS|FOB|CFR|CPT|CIF|CIP|DAP|DPU|DDP|DDU|CNF|C\s?&\s?F|C\s?\+\s?F)(?![A-Za-z0-9])/g;
const LABEL_RE = /(?:inco\s?terms?(?:\s*\(?\s*20\d\d\s*\)?)?|delivery\s+terms?|terms\s+of\s+(?:delivery|sale)|trade\s+terms?|price\s+terms?|shipping\s+terms?|price\s+basis|basis\s+of\s+(?:sale|price)|贸易\s*条\s*款|价\s*格\s*条\s*款|交\s*货\s*条\s*款|成\s*交\s*方\s*式)\s*[:\-–=]?\s*([^\n]{0,60})/gi;

function normTerm(raw) {
  const k = String(raw).toUpperCase().replace(/\s+/g, '');
  return SYNONYMS[k] || (INCOTERMS[k] ? k : null);
}
function termsIn(fragment) {
  const found = [];
  for (const m of fragment.matchAll(CODE_RE)) { const t = normTerm(m[1]); if (t) found.push({ term: t, match: m[0], index: m.index }); }
  for (const [re, t] of TERM_NAMES) {
    for (const m of fragment.matchAll(new RegExp(`\\b${re}\\b`, 'gi'))) found.push({ term: t, match: m[0], index: m.index });
  }
  // "DAT" only counts next to a label (it is also an abbreviation for "date")
  return found.sort((a, b) => a.index - b.index);
}

/**
 * @returns {{incoterm:string|null, confidence:'high'|'medium'|null, match:string|null,
 *            candidates:string[], ambiguous:boolean, source:string}}
 */
function detectIncoterm(text) {
  const t = String(text || '');
  const result = (incoterm, confidence, match, candidates, ambiguous, source) => ({ incoterm, confidence, match, candidates, ambiguous, source });
  // 1. Labelled
  const labelled = [];
  for (const m of t.matchAll(LABEL_RE)) {
    const frag = m[1];
    const dat = /(?<![A-Za-z])DAT(?![A-Za-z])/.exec(frag);
    const hits = termsIn(frag);
    if (dat) hits.push({ term: 'DPU', match: 'DAT', index: dat.index });
    hits.sort((a, b) => a.index - b.index);
    if (hits.length) labelled.push({ ...hits[0], line: (m[0].trim()).slice(0, 80) });
  }
  const lTerms = [...new Set(labelled.map(h => h.term))];
  if (lTerms.length === 1) return result(lTerms[0], 'high', labelled[0].line, lTerms, false, 'labelled on the invoice');
  if (lTerms.length > 1)  return result(null, null, null, lTerms, true, 'several labelled terms');
  // 2. Anywhere in the text
  // a bare "FOB value" / "CIF total" column heading is not the contract's Incoterm
  const any = termsIn(t).filter(h => !/^\s*(value|price|amount|total|cost|usd|us\$)/i.test(t.slice(h.index + h.match.length, h.index + h.match.length + 8)));
  const aTerms = [...new Set(any.map(h => h.term))];
  if (aTerms.length === 1) {
    const h = any[0];
    const line = t.slice(Math.max(0, t.lastIndexOf('\n', h.index) + 1), (t.indexOf('\n', h.index) + 1 || t.length + 1) - 1).trim().slice(0, 80);
    return result(aTerms[0], 'medium', line, aTerms, false, 'found in the invoice text');
  }
  return result(null, null, null, aTerms, aTerms.length > 1, aTerms.length > 1 ? 'several terms in the text' : 'not found');
}

module.exports = { detectIncoterm, deriveValuation, INCOTERMS, SADC_NEIGHBOURS, AFRICA, AIR_RATE, SADC_RATE, AFRICA_RATE, ROAD_RAIL_INSURANCE, SEA_OVERSEAS_RATE, SEA_OVERSEAS_INSURANCE };
