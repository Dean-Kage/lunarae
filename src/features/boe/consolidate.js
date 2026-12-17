/* Combine invoice lines that share a tariff code into one ASYCUDA item — without changing any tax.
 *
 * Why: ASYCUDA handles up to about 99 items per declaration and many items are heavy to capture;
 * an invoice with 5 kinds of LED bulb under 8539.52.00 should be ONE item, not five.
 *
 * Accuracy rules (do not relax without the owner's say-so):
 *  1. Lines are combined only when EVERYTHING that affects tax or the declaration is identical:
 *     8-digit HS code, country of origin, duty rate and duty basis (incl. which side of a
 *     "higher of" rate applied), excise / surtax / VAT / presumptive rates, foreign-currency duty
 *     basis, licence / CBCA / permit status, possible suspensions, and the unit of quantity.
 *  2. These lines are NEVER combined (they stay as their own item, with the reason shown):
 *     not classified · needs review · prohibited · specific duty waiting for a quantity ·
 *     vehicles (8702/8703/8704/8711 or any vehicle surcharge — each vehicle is declared on its own).
 *  3. Amounts are SUMMED from the lines the server calculated — nothing is recalculated here,
 *     so the declaration totals are exactly the same as before.
 *  4. Each combined group is then checked: rate × combined base must equal the summed tax
 *     (to within the cent-rounding of the separate lines). If not, the group is not combined.
 */

const VEHICLE_HEADINGS = ['8702', '8703', '8704', '8711'];
const MONEY = ['fob_value_usd', 'cif_value_usd', 'customs_duty_usd', 'ad_valorem_duty_usd', 'specific_duty_usd', 'excise_usd',
  'vat_base_usd', 'vat_usd', 'surtax_usd', 'vehicle_surcharge_usd', 'presumptive_tax_usd', 'duty_forex_usd', 'duty_local_currency_usd', 'total_duty_usd'];
const QTY = ['quantity', 'net_weight_kg', 'gross_weight_kg', 'volume_l'];

const num = v => Number(v) || 0;
const r2 = v => Math.round(v * 100) / 100;
const r4 = v => Math.round(v * 10000) / 10000;
const hs8 = v => String(v || '').replace(/\D/g, '').padEnd(8, '0').slice(0, 8);
const unitOf = l => String(l.unit || '').toLowerCase().replace(/\./g, '').trim();
const stable = v => JSON.stringify(v == null ? null : v);
const rateOf = (amount, base) => (num(base) > 0 ? r4(num(amount) / num(base)) : 0);
// Exact rates from the server line (vat_rate / presumptive_tax_rate, added 2026-12-17); older saved BOEs
// lack them, so fall back to amount ÷ base rounded to 0.1% — the tax check below still guards accuracy.
const vatRate = l => (l.vat_rate != null ? r4(num(l.vat_rate)) : Math.round(rateOf(l.vat_usd, l.vat_base_usd) * 1000) / 1000);
const presRate = l => (l.presumptive_tax_rate != null ? r4(num(l.presumptive_tax_rate)) : Math.round(rateOf(l.presumptive_tax_usd, l.cif_value_usd) * 1000) / 1000);

/** Why a line must stay on its own, or null when it may be combined. */
export function keepSeparateReason(l) {
  const hs = hs8(l.hs_code);
  if (l.unclassified || !/[1-9]/.test(hs)) return 'Not classified yet';
  if (l.compliance_status === 'PROHIBITED' || l.prohibited) return 'Prohibited item — declared on its own';
  if (l.review_required) return 'Needs review first (see the warnings on this line)';
  if (l.specific_duty_pending) return 'Specific duty waiting for a quantity';
  if (num(l.vehicle_surcharge_usd) > 0 || VEHICLE_HEADINGS.some(h => hs.startsWith(h))) return 'Vehicle — each vehicle is declared on its own';
  return null;
}

/** Everything that must be identical for two lines to share one ASYCUDA item. */
export function groupKey(l, origin) {
  return stable([
    hs8(l.hs_code),
    String(l.country_of_origin || l.origin || origin || '').toUpperCase(),
    r4(num(l.duty_rate)), l.duty_basis ? [l.duty_basis.kind, l.duty_basis.expr] : null, l.alternative_applied || null,
    r4(num(l.excise_rate)), r4(num(l.surtax_rate)),
    vatRate(l), presRate(l),
    l.duty_currency_basis || null, l.duty_forex_usd == null ? 'no-forex' : 'forex',
    !!l.import_licence_required, !!l.import_licence_likely, !!l.cbca_required, l.compliance_status || '',
    (l.other_permits || []).map(p => (typeof p === 'string' ? p : p && (p.name || p.permit || p.authority))).sort(),
    (l.possible_suspensions || []).map(s => `${s.id}:${s.applied ? 1 : 0}`).sort(),
    unitOf(l),
  ]);
}

/** Merge lines that were judged combinable into one item (amounts summed, never recalculated). */
function mergeGroup(lines) {
  const first = lines[0];
  const m = { ...first };
  for (const k of MONEY) {
    if (k === 'duty_forex_usd' || k === 'duty_local_currency_usd') m[k] = first[k] == null ? null : r2(lines.reduce((s, l) => s + num(l[k]), 0));
    else m[k] = r2(lines.reduce((s, l) => s + num(l[k]), 0));
  }
  for (const k of QTY) {
    const vals = lines.map(l => l[k]).filter(v => v != null && v !== '');
    if (vals.length) m[k] = +vals.reduce((s, v) => s + num(v), 0).toFixed(4);
  }
  m.unit_value_usd = num(m.quantity) > 0 ? +(m.fob_value_usd / num(m.quantity)).toFixed(4) : 0;
  const uniq = arr => [...new Set(arr.filter(Boolean))];
  m.duty_warnings = uniq(lines.flatMap(l => l.duty_warnings || []));
  m.control_warnings = uniq(lines.flatMap(l => l.control_warnings || []));
  m.source_lines = lines.map(l => l.line_no);
  m.source_descriptions = lines.map(l => String(l.description || '').trim());
  m.description = String(first.hs_description || first.description || '').trim() || first.description;
  m.commercial_description = summariseDescriptions(m.source_descriptions);
  m.confidence = lines.every(l => l.confidence != null) ? Math.min(...lines.map(l => num(l.confidence))) : null;
  m.merged = true;
  return m;
}

/** "Solar panel 550W; Solar panel 450W; +3 more" — short, for the commercial description. */
export function summariseDescriptions(descs, max = 70) {
  const list = [...new Set(descs.filter(Boolean))];
  let out = '';
  for (let i = 0; i < list.length; i++) {
    const rest = list.length - i - 1;
    const next = (out ? out + '; ' : '') + list[i];
    const tail = rest ? `; +${rest} more` : '';
    if ((next + tail).length > max) return (out || list[i].slice(0, max - 12)) + `; +${list.length - (out ? i : i + 1)} more`;
    out = next;
  }
  return out;
}

/**
 * Check that the combined item charges exactly what the separate lines charged:
 * for each tax, rate × combined base must match the summed tax within the separate lines' rounding.
 * Returns null when it matches, or a short reason.
 */
export function verifyGroup(lines, merged) {
  const tol = 0.01 * lines.length + 0.005;
  const checks = [];
  const f = lines[0];
  // Duty: ad valorem part on CIF. For "specific" / "higher of" lines the specific part is per unit and is summed.
  if (f.alternative_applied !== 'specific') {
    const adValorem = lines.every(l => l.ad_valorem_duty_usd != null) ? merged.ad_valorem_duty_usd : merged.customs_duty_usd - num(merged.specific_duty_usd);
    checks.push(['Customs duty', num(f.duty_rate) * merged.cif_value_usd, adValorem]);
  }
  if (num(f.excise_rate) > 0) checks.push(['Excise', num(f.excise_rate) * (merged.cif_value_usd + merged.customs_duty_usd), merged.excise_usd]);
  if (num(f.surtax_rate) > 0) checks.push(['Surtax', num(f.surtax_rate) * merged.cif_value_usd, merged.surtax_usd]);
  const vr = vatRate(f);
  if (vr > 0) checks.push(['VAT', vr * merged.vat_base_usd, merged.vat_usd]);
  const pr = presRate(f);
  if (pr > 0) checks.push(['Presumptive tax', pr * merged.cif_value_usd, merged.presumptive_tax_usd]);
  for (const [name, expected, actual] of checks) {
    const diff = Math.abs(r2(expected) - r2(actual));
    if (diff > tol) return `Combining would change ${name} by US$${diff.toFixed(2)} — kept as separate items`;
  }
  return null;
}

/**
 * @param {object[]} lines  BOE line_items as calculated by the server
 * @param {{origin?: string}} opts  consignment country of origin (used when lines carry none)
 * @returns {{ items: object[], separate: {line_no:any, reason:string}[], stats: object }}
 *   items: what goes into the ASYCUDA XML, numbered item_no 1..n, each with source_lines
 */
export function consolidateLines(lines, { origin } = {}) {
  const ordered = (lines || []).slice().sort((a, b) => num(a.line_no) - num(b.line_no));
  const groups = new Map();            // key → lines (insertion order = first appearance)
  const out = [];                      // [{ kind:'single'|'group', ... }] in invoice order
  const separate = [];
  for (const l of ordered) {
    const why = keepSeparateReason(l);
    if (why) { out.push({ kind: 'single', line: l, reason: why }); continue; }
    const k = groupKey(l, origin);
    if (!groups.has(k)) { groups.set(k, []); out.push({ kind: 'group', key: k }); }
    groups.get(k).push(l);
  }

  const items = [];
  for (const o of out) {
    if (o.kind === 'single') {
      items.push({ ...o.line, source_lines: [o.line.line_no], merged: false, separate_reason: o.reason });
      separate.push({ line_no: o.line.line_no, reason: o.reason });
      continue;
    }
    const g = groups.get(o.key);
    if (g.length === 1) { items.push({ ...g[0], source_lines: [g[0].line_no], merged: false }); continue; }
    const merged = mergeGroup(g);
    const problem = verifyGroup(g, merged);
    if (problem) {
      for (const l of g) { items.push({ ...l, source_lines: [l.line_no], merged: false, separate_reason: problem }); separate.push({ line_no: l.line_no, reason: problem }); }
    } else items.push(merged);
  }
  items.forEach((it, i) => { it.item_no = i + 1; });

  const sum = (arr, k) => r2(arr.reduce((s, x) => s + num(x[k]), 0));
  return {
    items,
    separate,
    stats: {
      invoice_lines: ordered.length,
      items: items.length,
      combined_groups: items.filter(i => i.merged).length,
      lines_combined: items.filter(i => i.merged).reduce((s, i) => s + i.source_lines.length, 0),
      over_limit: items.length > 99,
      // Totals must be unchanged — shown so anyone can check
      totals_match: MONEY.filter(k => !/forex|local_currency/.test(k)).every(k => sum(items, k) === sum(ordered, k)),
    },
  };
}

/** CSV schedule: which invoice lines went into which ASYCUDA item (to keep with the declaration). */
export function consolidationScheduleCsv(lines, result) {
  const esc = v => { const t = String(v == null ? '' : v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const itemOf = new Map();
  for (const it of result.items) for (const n of it.source_lines) itemOf.set(n, it);
  const rows = [['ASYCUDA item', 'Invoice line', 'HS code', 'Invoice description', 'Quantity', 'Unit', 'FOB USD', 'CIF USD', 'Duty USD', 'VAT USD', 'Note']];
  for (const l of (lines || []).slice().sort((a, b) => num(a.line_no) - num(b.line_no))) {
    const it = itemOf.get(l.line_no) || {};
    rows.push([it.item_no, l.line_no, l.hs_code, l.description, l.quantity, l.unit || '', num(l.fob_value_usd).toFixed(2), num(l.cif_value_usd).toFixed(2),
      num(l.customs_duty_usd).toFixed(2), num(l.vat_usd).toFixed(2), it.merged ? `Combined with ${it.source_lines.length - 1} other line(s)` : (it.separate_reason || '')]);
  }
  return rows.map(r => r.map(esc).join(',')).join('\r\n');
}

/* The user's choice in the BOE screens ("Combine lines with the same tariff code"); on by default.
   Stored in this browser so the download and the saved copy of the XML agree. */
const PREF_KEY = 'lunarae_boe_consolidate';
export function consolidatePreference() {
  try { return typeof localStorage === 'undefined' || localStorage.getItem(PREF_KEY) !== 'off'; } catch { return true; }
}
export function setConsolidatePreference(on) {
  try { localStorage.setItem(PREF_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
}
