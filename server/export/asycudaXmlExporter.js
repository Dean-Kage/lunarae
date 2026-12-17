'use strict';

/**
 * Server-side ASYCUDA XML generator for Zimbabwe customs declarations.
 *
 * This is the authoritative port of the client-side generateASYCUDAXml() function
 * in LunaraeBOE.jsx. The XML structure is identical so that files generated here
 * are compatible with the same ASYCUDA World file-import workflow.
 *
 * Key differences from the client-side version:
 *   - VAT rate uses ZW_VAT_RATE (15.5%) from server/constants.js — not 14.5
 *   - country_of_origin comes from the worksheet record — not hardcoded ZA
 *   - All financial values come from the authoritative server-side worksheet — not
 *     frontend-computed values
 *   - Called only after worksheet validation has passed
 */

const { ZW_VAT_RATE } = require('../constants');
const { DEFAULT_TAX_CODES } = require('./asycudaTaxCodes');
const { consolidateLines } = require('./consolidateLines');

// ── Lookup tables ─────────────────────────────────────────────────────────────

const PORT_CODES = {
  'Beitbridge':         'ZWBB',
  'Forbes (Mutare)':    'ZWMT',
  'Chirundu':           'ZWCH',
  'Plumtree':           'ZWPL',
  'Victoria Falls':     'ZWVF',
  'Harare Airport':     'ZWHA',
  'Bulawayo Airport':   'ZWBA',
};

// Map worksheet transport_mode (stored as lowercase) to ASYCUDA numeric mode code
const TRANSPORT_MODE_CODES = {
  sea:     '10',
  rail:    '20',
  road:    '30',
  air:     '40',
  courier: '40', // treated as air for ASYCUDA purposes
};

// ISO 3166-1 alpha-2 country codes — used to resolve full country names stored in worksheets.
// Worksheets may store either the full name ("South Africa") or the 2-letter code ("ZA").
const COUNTRY_CODES = {
  'Afghanistan':'AF','Albania':'AL','Algeria':'DZ','Angola':'AO','Argentina':'AR',
  'Australia':'AU','Austria':'AT','Belgium':'BE','Botswana':'BW','Brazil':'BR',
  'Bulgaria':'BG','Burundi':'BI','Cameroon':'CM','Canada':'CA','Chad':'TD',
  'Chile':'CL','China':'CN','Comoros':'KM','Croatia':'HR','Cuba':'CU',
  'Cyprus':'CY','Czech Republic':'CZ','Democratic Republic of the Congo':'CD','Denmark':'DK',
  'Djibouti':'DJ','Egypt':'EG','Eritrea':'ER','Eswatini':'SZ','Ethiopia':'ET',
  'Finland':'FI','France':'FR','Germany':'DE','Ghana':'GH','Greece':'GR',
  'Hungary':'HU','India':'IN','Indonesia':'ID','Iran':'IR','Iraq':'IQ',
  'Ireland':'IE','Israel':'IL','Italy':'IT','Japan':'JP','Jordan':'JO',
  'Kenya':'KE','Libya':'LY','Madagascar':'MG','Malawi':'MW','Malaysia':'MY',
  'Mauritius':'MU','Mexico':'MX','Mozambique':'MZ','Namibia':'NA','Netherlands':'NL',
  'Nigeria':'NG','Norway':'NO','Pakistan':'PK','Poland':'PL','Portugal':'PT',
  'Romania':'RO','Russia':'RU','Rwanda':'RW','Saudi Arabia':'SA','Seychelles':'SC',
  'Singapore':'SG','Somalia':'SO','South Africa':'ZA','Spain':'ES','Sudan':'SD',
  'Sweden':'SE','Switzerland':'CH','Tanzania':'TZ','Thailand':'TH','Turkey':'TR',
  'Uganda':'UG','Ukraine':'UA','United Arab Emirates':'AE','United Kingdom':'GB',
  'United States':'US','United States of America':'US','Zambia':'ZM','Zimbabwe':'ZW',
  'DRC':'CD','Congo':'CD',
};

// Resolve a country value (full name or 2-letter ISO code) to a 2-letter code.
// Returns the resolved code, the raw 2-letter slice if unrecognised, or the fallback.
function resolveCountryCode(value, fallback = 'ZW') {
  if (!value) return fallback;
  const s = String(value).trim();
  if (s.length === 2) return s.toUpperCase(); // already a 2-letter code
  return COUNTRY_CODES[s] || COUNTRY_CODES[s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())]
    || fallback;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function n(v, d = 2) {
  return Number(v || 0).toFixed(d);
}

function nn(v) {
  return Number(v || 0);
}

// Normalise HS code to 8 digits, no punctuation
function normaliseHS(code) {
  if (!code) return '00000000';
  const cleaned = String(code).replace(/[.\s-]/g, '');
  return cleaned.padEnd(8, '0').slice(0, 8);
}

// Escape XML special characters in text content
function xe(text) {
  return String(text || '')
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&apos;');
}

// ── Validation ────────────────────────────────────────────────────────────────

/**
 * Validate a worksheet before XML generation.
 *
 * Returns { valid: true } or { valid: false, fields: string[] }.
 * Does NOT generate XML — call generateXml() only if valid.
 *
 * @param {object} ws  Parsed worksheet row from DB (line_items already JSON-parsed)
 * @returns {{ valid: boolean, fields?: string[] }}
 */
function validateWorksheet(ws) {
  const missing = [];

  if (!ws.importer || !String(ws.importer).trim()) missing.push('importer');
  if (!ws.exporter || !String(ws.exporter).trim()) missing.push('exporter');
  if (!ws.invoice_number || !String(ws.invoice_number).trim()) missing.push('invoice_number');
  if (!ws.currency || !String(ws.currency).trim()) missing.push('currency');

  const exchRate = parseFloat(ws.exchange_rate);
  if (!exchRate || exchRate <= 0) missing.push('exchange_rate (must be > 0)');

  const cifValue = parseFloat(ws.cif_value_usd || ws.invoice_value_usd);
  if (!cifValue || cifValue <= 0) missing.push('cif_value_usd or invoice_value_usd (must be > 0)');

  // Line items
  const items = Array.isArray(ws.line_items) ? ws.line_items : [];
  if (items.length === 0) missing.push('line_items (at least one cargo line is required)');

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const lineLabel = `line_items[${i + 1}]`;
    if (!item.description && !item.desc) missing.push(`${lineLabel}.description`);
    if (!item.hs_code || normaliseHS(item.hs_code) === '00000000') {
      missing.push(`${lineLabel}.hs_code (valid 8-digit HS code required)`);
    }
  }

  return missing.length === 0
    ? { valid: true }
    : { valid: false, fields: missing };
}

// ── XML generator ─────────────────────────────────────────────────────────────

/**
 * Generate ASYCUDA-compatible XML from a validated worksheet.
 *
 * This is a server-side port of LunaraeBOE.jsx:generateASYCUDAXml().
 * XML structure is preserved for ASYCUDA World file-import compatibility.
 *
 * @param {object} ws           Parsed worksheet row (line_items already JSON-parsed)
 * @param {number} rbzRate      RBZ USD→ZWG exchange rate (must be > 0)
 * @returns {string}            UTF-8 XML string
 */
/**
 * Taxation lines for one item. Customs duty and VAT always (first, in that order); excise, surtax, vehicle surcharge and
 * presumptive tax only when the amount is > 0 AND an ASYCUDA code is configured for it
 * (export/asycudaTaxCodes.js). Amounts and bases in national currency.
 */
function taxationLines(item, rbz, codes = DEFAULT_TAX_CODES) {
  const cif = nn(item.cif_value_usd), duty = nn(item.customs_duty_usd)
  const lines = [], omitted = []
  const push = (key, base, rate, amount) => {
    if (!codes[key]) { if (amount > 0) omitted.push(key); return }
    lines.push({ code: codes[key], base, rate, amount })
  }
  push('duty', cif * rbz, nn(item.duty_rate) * 100, duty * rbz)
  push('vat', (nn(item.vat_base_usd) || (cif + duty)) * rbz, ZW_VAT_RATE, nn(item.vat_usd) * rbz)
  if (nn(item.excise_usd) > 0) push('excise', cif * rbz, nn(item.excise_rate) * 100, nn(item.excise_usd) * rbz)
  if (nn(item.surtax_usd) > 0) push('surtax', cif * rbz, nn(item.surtax_rate) * 100, nn(item.surtax_usd) * rbz)
  if (nn(item.vehicle_surcharge_usd) > 0) push('vehicle_surcharge', cif * rbz, nn(item.vehicle_surcharge_rate) * 100, nn(item.vehicle_surcharge_usd) * rbz)
  if (nn(item.presumptive_tax_usd) > 0) push('presumptive_tax', cif * rbz, 20, nn(item.presumptive_tax_usd) * rbz)
  const xml = lines.map(l => `      <Taxation_line>
        <Duty_tax_code>${xe(l.code)}</Duty_tax_code>
        <Duty_tax_Base>${n(l.base)}</Duty_tax_Base>
        <Duty_tax_rate>${n(l.rate, 1)}</Duty_tax_rate>
        <Duty_tax_amount>${n(l.amount)}</Duty_tax_amount>
        <Duty_tax_MP>1</Duty_tax_MP>
      </Taxation_line>`).join('\n')
  return { xml, total: lines.reduce((t, l) => t + l.amount, 0), omitted }
}

/**
 * The items that go into the XML. With consolidate on (the default), invoice lines that share the
 * same tariff code and every tax/permit attribute become ONE ASYCUDA item, using the same rules as
 * the BOE pages (export/consolidateLines.js, generated from src/features/boe/consolidate.js).
 * Amounts are summed, never recalculated. Lines whose recalculation failed are kept on their own.
 * @returns {{ items: object[], stats: object|null, separate: object[] }}
 */
function declarationItems(ws, { consolidate = true } = {}) {
  const lines = (Array.isArray(ws.line_items) ? ws.line_items : []).map((l, i) => ({
    ...l,
    line_no: l.line_no != null ? l.line_no : i + 1,
    hs_code: l.hs_code || l.approved_hs,
    description: l.description || l.desc,
    quantity: l.quantity != null ? l.quantity : l.qty,
    review_required: l.review_required || !!l._recalc_error,
  }));
  if (!consolidate) return { items: lines, stats: null, separate: [] };
  const origin = resolveCountryCode(ws.country_of_export || ws.country_of_origin || '', 'ZW');
  const r = consolidateLines(lines, { origin });
  return { items: r.items, stats: r.stats, separate: r.separate };
}

/** taxCodes: from export/asycudaTaxCodes.js (defaults 101 duty, 102 VAT, 103 surtax).
 *  opts.consolidate (default true): combine same-tariff lines — see declarationItems(). */
function generateXml(ws, rbzRate, taxCodes = DEFAULT_TAX_CODES, opts = {}) {
  const now     = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const ref     = `LUN-${Date.now().toString().slice(-8)}`;
  const rbz     = parseFloat(rbzRate) || 1;

  // Customs office — derive from port_of_entry if stored, else default to Beitbridge
  const portEntry  = (ws.port_of_entry || '').trim();
  const officeCode = PORT_CODES[portEntry] || 'ZWBB';
  const officeName = portEntry
    ? `${portEntry.toUpperCase()} CUSTOM HOUSE`
    : 'BEITBRIDGE CUSTOM HOUSE';

  // Transport mode
  const modeCode = TRANSPORT_MODE_CODES[String(ws.transport_mode || '').toLowerCase()] || '30';

  // Country of origin — resolve from worksheet. Field may hold a full name ("South Africa")
  // or a 2-letter ISO code ("ZA"); resolveCountryCode() handles both cases.
  const _rawCountry       = ws.country_of_export || ws.country_of_origin || '';
  const exportCountryCode = resolveCountryCode(_rawCountry, 'ZW');
  const exportCountryName = _rawCountry || 'Zimbabwe';

  // Financial totals from authoritative worksheet record
  const totalFob      = nn(ws.invoice_value_usd);
  const freightUsd    = nn(ws.freight_usd);
  const insuranceUsd  = nn(ws.insurance_usd);
  const totalCifUsd   = nn(ws.cif_value_usd) || (totalFob + freightUsd + insuranceUsd);
  const items         = declarationItems(ws, opts).items;

  const itemsXml = items.map((item, idx) => {
    const fob       = nn(item.fob_value_usd);
    const cif       = nn(item.cif_value_usd);
    const cifZwg    = cif * rbz;
    const dutyUsd   = nn(item.customs_duty_usd);
    const dutyAmt   = dutyUsd * rbz;
    const vatUsd    = nn(item.vat_usd);
    const vatAmt    = vatUsd * rbz;
    // VAT base from stored authoritative field (CIF + duty + excise).
    // Falls back to (CIF + duty) for line items created before vat_base_usd was added.
    const vatBaseUsd = nn(item.vat_base_usd) || (cif + dutyUsd);
    const tax       = taxationLines(item, rbz, taxCodes);
    const totalTax  = tax.total;
    const hs        = normaliseHS(item.hs_code || item.approved_hs);
    const desc      = xe(String(item.description || item.desc || '').slice(0, 70));
    const commDesc  = xe(String(item.commercial_description || item.description || item.desc || '').slice(0, 70));
    const qty       = item.quantity || item.qty || 0;
    const dutyRate  = nn(item.duty_rate) * 100; // duty_rate stored as decimal (0.4 → 40%)
    const freightShare = fob > 0 && totalFob > 0 ? fob / totalFob : 0;

    return `  <Item>
    <Packages>
      <Number_of_packages>${qty}</Number_of_packages>
      <Marks1_of_packages>ADD</Marks1_of_packages>
      <Kind_of_packages_code>15</Kind_of_packages_code>
      <Kind_of_packages_name>Part of a package</Kind_of_packages_name>
    </Packages>
    <Tarification>
      <HScode>
        <Commodity_code>${hs}</Commodity_code>
        <Precision_1>000</Precision_1>
      </HScode>
      <Extended_customs_procedure>4000</Extended_customs_procedure>
      <National_customs_procedure>000</National_customs_procedure>
      <Item_price>${n(fob * rbz)}</Item_price>
    </Tarification>
    <Goods_description>
      <Country_of_origin_code>${exportCountryCode}</Country_of_origin_code>
      <Description_of_goods>${desc}</Description_of_goods>
      <Commercial_Description>${commDesc}</Commercial_Description>
    </Goods_description>
    <Licence_number>${item.import_licence_required ? 'REQD' : 'OGIL'}</Licence_number>
    <Taxation>
      <Item_taxes_amount>${n(totalTax)}</Item_taxes_amount>
      <Item_taxes_mode_of_payment>1</Item_taxes_mode_of_payment>
${tax.xml}
    </Taxation>
    <Valuation_item>
      <Weight_itm><Gross_weight_itm>1</Gross_weight_itm><Net_weight_itm>1</Net_weight_itm></Weight_itm>
      <Total_CIF_itm>${n(cifZwg)}</Total_CIF_itm>
      <Statistical_value>${n(cifZwg)}</Statistical_value>
      <Item_Invoice>
        <Amount_national_currency>${n(fob * rbz)}</Amount_national_currency>
        <Amount_foreign_currency>${n(fob)}</Amount_foreign_currency>
        <Currency_code>${xe(ws.currency || 'USD')}</Currency_code>
        <Currency_rate>${n(rbz)}</Currency_rate>
      </Item_Invoice>
      <item_internal_freight>
        <Amount_foreign_currency>${n(freightUsd * freightShare)}</Amount_foreign_currency>
        <Currency_code>${xe(ws.currency || 'USD')}</Currency_code>
        <Currency_rate>${n(rbz)}</Currency_rate>
      </item_internal_freight>
      <item_insurance>
        <Amount_foreign_currency>${n(insuranceUsd * freightShare)}</Amount_foreign_currency>
        <Currency_code>${xe(ws.currency || 'USD')}</Currency_code>
        <Currency_rate>${n(rbz)}</Currency_rate>
      </item_insurance>
    </Valuation_item>
  </Item>`;
  }).join('\n');

  const totalPackages = items.reduce((s, i) => s + (i.quantity || i.qty || 0), 0);

  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<ASYCUDA>
  <Property>
    <Forms><Number_of_the_form>1</Number_of_the_form><Total_number_of_forms>1</Total_number_of_forms></Forms>
    <Nbers>
      <Total_number_of_items>${items.length}</Total_number_of_items>
      <Total_number_of_packages>${totalPackages}</Total_number_of_packages>
    </Nbers>
    <Date_of_declaration>${dateStr}</Date_of_declaration>
  </Property>
  <Identification>
    <Office_segment>
      <Customs_clearance_office_code>${officeCode}</Customs_clearance_office_code>
      <Customs_Clearance_office_name>${xe(officeName)}</Customs_Clearance_office_name>
    </Office_segment>
    <Type>
      <Type_of_declaration>IM</Type_of_declaration>
      <Declaration_gen_procedure_code>4</Declaration_gen_procedure_code>
    </Type>
  </Identification>
  <Traders>
    <Exporter><Exporter_name>${xe((ws.exporter || '').toUpperCase())}</Exporter_name></Exporter>
    <Consignee><Consignee_name>${xe((ws.importer || '').toUpperCase())}</Consignee_name></Consignee>
  </Traders>
  <Declarant>
    <Declarant_code>${xe(ws.importer_tin || '')}</Declarant_code>
    <Declarant_name>${xe((ws.importer || '').toUpperCase())}</Declarant_name>
    <Reference><Number>${xe(ref)}</Number></Reference>
  </Declarant>
  <General_information>
    <Country>
      <Export>
        <Export_country_code>${exportCountryCode}</Export_country_code>
        <Export_country_name>${xe(exportCountryName)}</Export_country_name>
      </Export>
      <Destination>
        <Destination_country_code>ZW</Destination_country_code>
        <Destination_country_name>Zimbabwe</Destination_country_name>
      </Destination>
    </Country>
    <Value_details>${n(totalFob * rbz)}</Value_details>
  </General_information>
  <Transport>
    <Means_of_transport>
      <Border_information>
        <Identity>ADD</Identity>
        <Nationality>${exportCountryCode}</Nationality>
        <Mode>${modeCode}</Mode>
      </Border_information>
    </Means_of_transport>
    <Delivery_terms>
      <Code>CIF</Code>
      <Place>${xe(portEntry || 'BEITBRIDGE').toUpperCase()}</Place>
    </Delivery_terms>
    <Location_of_goods>LOC07</Location_of_goods>
  </Transport>
  <Valuation>
    <Total_cost>${n(totalFob * rbz)}</Total_cost>
    <Total_CIF>${n(totalCifUsd * rbz)}</Total_CIF>
    <Gs_Invoice>
      <Amount_national_currency>${n(totalFob * rbz)}</Amount_national_currency>
      <Amount_foreign_currency>${n(totalFob)}</Amount_foreign_currency>
      <Currency_code>${xe(ws.currency || 'USD')}</Currency_code>
      <Currency_rate>${n(rbz)}</Currency_rate>
    </Gs_Invoice>
    <Gs_internal_freight>
      <Amount_national_currency>${n(freightUsd * rbz)}</Amount_national_currency>
      <Amount_foreign_currency>${n(freightUsd)}</Amount_foreign_currency>
      <Currency_code>${xe(ws.currency || 'USD')}</Currency_code>
      <Currency_rate>${n(rbz)}</Currency_rate>
    </Gs_internal_freight>
    <Gs_insurance>
      <Amount_national_currency>${n(insuranceUsd * rbz)}</Amount_national_currency>
      <Amount_foreign_currency>${n(insuranceUsd)}</Amount_foreign_currency>
      <Currency_code>${xe(ws.currency || 'USD')}</Currency_code>
      <Currency_rate>${n(rbz)}</Currency_rate>
    </Gs_insurance>
  </Valuation>
${itemsXml}
</ASYCUDA>`;
}

// ── Safe filename helper ───────────────────────────────────────────────────────

/**
 * Build a safe Content-Disposition filename for the XML download.
 * Strips all characters except alphanumerics, hyphens, underscores, and dots.
 */
function safeFilename(ws) {
  const base = [
    'ASYCUDA',
    String(ws.invoice_number || ws.id || 'declaration').replace(/[^a-zA-Z0-9_-]/g, '_'),
    new Date().toISOString().slice(0, 10),
  ].join('_');
  return `${base}.xml`;
}

module.exports = { validateWorksheet, generateXml, declarationItems, taxationLines, safeFilename };
