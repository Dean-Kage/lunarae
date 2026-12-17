/* BOE helpers
   COPIED VERBATIM from src/pages/LunaraeBOE.jsx (sha256 7d44ea20ddb0…) by a generator so the new
   BOE workspace (/boe/workspace) runs exactly the same calculation and API flow as /boe.
   On 17 Dec 2026 the ASYCUDA XML generator (line consolidation + XML escaping) was updated in
   both copies, with the owner's approval. Do not change the logic here without
   changing it there too — or, once the workspace replaces /boe, delete the copy in LunaraeBOE. */
/* Duty, VAT, excise, surtax, CBCA, licences and prohibitions all come from the server
   (SI 203/2022 tariff + supplied SIs). This page no longer holds its own HS table: the
   local 236-code table used to override the server's rates and controls (defect D2). */

import { consolidateLines, consolidatePreference } from './consolidate.js';

// Normalise HS code — strip dots, pad to 8 digits
function normaliseHS(raw) {
  if (!raw) return null;
  const s = String(raw).replace(/\./g, "").replace(/[^0-9]/g, "");
  if (s.length < 6) return null;
  return s.padEnd(8, "0").slice(0, 8);
}

/* ═══════════════════════════════════════════════════════════════════
   CHUNK PROCESSOR
   Splits large invoices into batches of MAX_BATCH items before
   sending to Claude to avoid token-limit JSON truncation errors.
   ═══════════════════════════════════════════════════════════════════ */
const MAX_BATCH = 50;  // max line items per API call / hybrid chunk size

function chunkLines(lines) {
  const chunks = [];
  for (let i = 0; i < lines.length; i += MAX_BATCH) {
    chunks.push(lines.slice(i, i + MAX_BATCH));
  }
  return chunks;
}


// Normalize any parser output into a guaranteed array with numeric fields.
// Prevents .reduce() errors when review-grid rows have string values.
function normalizeRows(input) {
  const arr = Array.isArray(input) ? input
    : (input && Array.isArray(input.rows)) ? input.rows
    : []
  return arr.map((r, i) => ({
    no:         r.no         ?? (i + 1),
    desc:       String(r.desc || '').trim(),
    hs:         r.hs         || null,
    qty:        Number(r.qty) > 0 ? Number(r.qty) : 1,
    packages:   r.packages   != null ? Number(r.packages) : null,
    unit:       r.unit       || null,
    unitPrice:  r.unitPrice  != null ? Number(r.unitPrice) : null,
    value:      Number(r.value) || 0,
    parseConfidence: r.parseConfidence ?? 0,
    rawLine:    r.rawLine    || '',
  }))
}


/* ── Safe JSON extraction — never throws, handles AI markdown fences ───────── */
function safeJsonParse(text) {
  // Strip markdown code fences if present
  const clean = String(text || '').replace(/```json|```/g, '').trim();
  const s = clean.indexOf('{');
  const e = clean.lastIndexOf('}');
  if (s === -1 || e <= s) {
    console.error('[BOE] safeJsonParse: no JSON object in response. Preview:', clean.slice(0, 200));
    return { line_items: [], parse_error: true };
  }
  try {
    return JSON.parse(clean.slice(s, e + 1));
  } catch (err) {
    console.error('[BOE] safeJsonParse failed:', err.message);
    console.error('[BOE] Attempted (first 400 chars):', clean.slice(s, s + 400));
    return { line_items: [], parse_error: true };
  }
}

/* ── Fetch with exponential-backoff retry ──────────────────────────────────── */
async function fetchWithRetry(url, opts, maxAttempts = 3) {
  let last;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res  = await fetch(url, opts);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || data.error || `HTTP ${res.status}`);
      return data;
    } catch (e) {
      last = e;
      if (attempt < maxAttempts) await new Promise(r => setTimeout(r, attempt * 1500));
    }
  }
  throw last;
}

/* ═══════════════════════════════════════════════════════════════════
   BOE SUMMARY — totals and alerts from the server's line items
   No rate, control or confidence is changed here (D2).
   ═══════════════════════════════════════════════════════════════════ */
// Customs value (VDP) is computed by the server — POST /api/process/valuation (customs/valuation.js):
// the invoice value is converted to FOB by its Incoterm, then freight and insurance come from the
// documents or the statutory defaults (air 15% of FOB, capped; SADC neighbours 5%; rest of Africa
// 7.5%; road/rail insurance 1%). Nothing is estimated in the browser (D4).
const INCOTERMS = ["EXW","FCA","FAS","FOB","CFR","CPT","CIF","CIP","DAP","DPU","DDP"];
const PRE_BOARD_TERMS = ["EXW","FCA","FAS"], DELIVERED_TERMS = ["DAP","DPU","DDP"];

// Client-side placeholder for items whose batch failed (D6) — mirrors server unclassifiedLine.
function unclassifiedLine(item, reason) {
  const fob = Number(item.value) || 0;
  return {
    line_no: item.no, description: item.desc, hs_code: item.hs || "", quantity: item.qty || 1,
    fob_value_usd: +fob.toFixed(2), cif_value_usd: 0, duty_rate: 0, customs_duty_usd: 0, excise_usd: 0,
    surtax_usd: 0, vehicle_surcharge_usd: 0, presumptive_tax_usd: 0, vat_base_usd: 0, vat_usd: 0, total_duty_usd: 0, cbca_required: false,
    import_licence_required: false, compliance_status: "FLAGGED", confidence: null,
    review_required: true, unclassified: true,
    duty_warnings: [`NOT CLASSIFIED: ${reason}. Duty and taxes for this line are not included in the totals.`],
  };
}

// ASYCUDA Duty_tax_code per tax — server/export/asycudaTaxCodes.js (Admin → ASYCUDA tax codes).
// A tax with a blank code is left out of the XML and flagged on the BOE.
const DEFAULT_TAX_CODES = { duty:"101", vat:"102", surtax:"103", excise:"", vehicle_surcharge:"", presumptive_tax:"" };
const TAX_FIELDS = [
  ["excise", "excise_usd", "Excise duty"], ["surtax", "surtax_usd", "Surtax"],
  ["vehicle_surcharge", "vehicle_surcharge_usd", "Vehicle surcharge"], ["presumptive_tax", "presumptive_tax_usd", "Presumptive tax"],
];

function summariseBoe(result, rbzRate, basis = {}) {
  const rbz = parseFloat(rbzRate) || 13.5;
  const lines = (result.line_items || []).slice().sort((a, b) => (a.line_no ?? 0) - (b.line_no ?? 0));
  const sum = k => lines.reduce((s, i) => s + (Number(i[k]) || 0), 0);
  const totalCustDuty = sum("customs_duty_usd"), totalVat = sum("vat_usd"), totalCif = sum("cif_value_usd");
  const totalExcise = sum("excise_usd"), totalSurtax = sum("surtax_usd");
  const totalSurcharge = sum("vehicle_surcharge_usd"), totalPresumptive = sum("presumptive_tax_usd");
  const totalForex = sum("duty_forex_usd");
  const totalPayable = totalCustDuty + totalExcise + totalSurtax + totalVat + totalSurcharge + totalPresumptive;

  const alerts = (result.compliance_alerts || []).filter(a => !a._auto);
  const add = (severity, item, alert, action_required) => alerts.push({ severity, item, alert, action_required, _auto: true });
  const unclassified = lines.filter(l => l.unclassified);
  if (unclassified.length) add("HIGH", `${unclassified.length} line(s)`, "Some items were not classified (batch failed); their duty is NOT in the totals", "Re-run the BOE or classify these lines before registering");
  lines.filter(l => l.compliance_status === "PROHIBITED").forEach(l => add("HIGH", `Line ${l.line_no}: ${l.description}`, (l.control_warnings || [])[0] || "Prohibited import", "Do not register — resolve the prohibition first"));
  const review = lines.filter(l => l.review_required && !l.unclassified && l.compliance_status !== "PROHIBITED");
  if (review.length) add("MEDIUM", `${review.length} line(s)`, "Lines need checking (rate, specific duty, excise, licence or classification) — see the warnings on each line", "Review the flagged lines");
  (basis.warnings || []).forEach(w => add(w.level, "Customs value", w.text, w.level === "HIGH" ? "Enter the missing amount from the invoice / transport documents" : "Check against the invoice and transport documents"));
  if (basis.taxClearance == null) add("MEDIUM", "Tax clearance (ITF 263)", "Not stated whether the importer holds a valid tax clearance certificate", "Select it in the sidebar — commercial importers without one pay 20% presumptive tax on the customs value");
  const taxCodes = result.asycuda_tax_codes || DEFAULT_TAX_CODES;
  const noCode = TAX_FIELDS.filter(([key, field]) => !taxCodes[key] && sum(field) > 0).map(([, , label]) => label);
  if (noCode.length) add("MEDIUM", "ASYCUDA XML", `${noCode.join(", ")} ${noCode.length > 1 ? "are" : "is"} in the totals but not in the XML taxation lines — no ASYCUDA tax code is set`, "Add the line when capturing the entry in ASYCUDA, or ask an administrator to set the code (Admin → ASYCUDA tax codes)");
  if (!result.country_of_origin) add("HIGH", "Country of origin", "Country of origin not entered", "Select the country of origin (affects preferential duty and the ASYCUDA XML)");

  return {
    ...result,
    line_items: lines,
    compliance_alerts: alerts,
    ready_to_register: !alerts.some(a => a.severity === "HIGH") && !review.length,
    totals: {
      ...result.totals,
      total_cif_usd: parseFloat(totalCif.toFixed(2)),
      total_customs_duty_usd: parseFloat(totalCustDuty.toFixed(2)),
      total_vat_usd: parseFloat(totalVat.toFixed(2)),
      total_excise_usd: parseFloat(totalExcise.toFixed(2)),
      total_surtax_usd: parseFloat(totalSurtax.toFixed(2)),
      total_vehicle_surcharge_usd: parseFloat(totalSurcharge.toFixed(2)),
      total_presumptive_tax_usd: parseFloat(totalPresumptive.toFixed(2)),
      total_duty_forex_usd: parseFloat(totalForex.toFixed(2)),
      total_duty_payable_usd: parseFloat(totalPayable.toFixed(2)),
      total_duty_payable_zwg: parseFloat((totalPayable * rbz).toFixed(2)),
    },
  };
}

const COUNTRY_CODES = {
    "Afghanistan":"AF","Albania":"AL","Algeria":"DZ","Angola":"AO","Argentina":"AR",
    "Australia":"AU","Austria":"AT","Belgium":"BE","Botswana":"BW","Brazil":"BR",
    "Canada":"CA","China":"CN","Congo (DRC)":"CD","Cote d'Ivoire":"CI","Denmark":"DK",
    "Egypt":"EG","Ethiopia":"ET","Finland":"FI","France":"FR","Germany":"DE",
    "Ghana":"GH","Greece":"GR","Hong Kong":"HK","India":"IN","Indonesia":"ID",
    "Ireland":"IE","Israel":"IL","Italy":"IT","Japan":"JP","Kenya":"KE",
    "Lesotho":"LS","Malawi":"MW","Malaysia":"MY","Mauritius":"MU","Mexico":"MX",
    "Mozambique":"MZ","Namibia":"NA","Netherlands":"NL","New Zealand":"NZ","Nigeria":"NG",
    "Norway":"NO","Pakistan":"PK","Portugal":"PT","Russian Federation":"RU","Rwanda":"RW",
    "Saudi Arabia":"SA","Singapore":"SG","South Africa":"ZA","South Korea":"KR","Spain":"ES",
    "Sri Lanka":"LK","Sudan":"SD","Eswatini":"SZ","Sweden":"SE","Switzerland":"CH",
    "Taiwan":"TW","Tanzania":"TZ","Thailand":"TH","Uganda":"UG",
    "United Arab Emirates":"AE","United Kingdom":"GB","United States":"US",
    "Zambia":"ZM","Zimbabwe":"ZW",
  };

/* ═══════════════════════════════════════════════════════════════════
   ASYCUDA XML GENERATOR
   ═══════════════════════════════════════════════════════════════════ */
// opts.consolidate (default: the user's choice, on unless turned off): lines with the same tariff code and the same tax treatment become one
// ASYCUDA item (./consolidate.js — totals unchanged, flagged lines and vehicles kept on their own).
function generateASYCUDAXml(boe, rbzRate, opts = {}) {
  const xesc = v => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const now = new Date();
  const dateStr = now.toISOString().split("T")[0];
  const ref = `LUN-${Date.now().toString().slice(-8)}`;
  const rbz = parseFloat(rbzRate) || 13.5;
  const portCodes = {
    "Beitbridge": "ZWBB", "Forbes (Mutare)": "ZWMT", "Chirundu": "ZWCH",
    "Plumtree": "ZWPL", "Victoria Falls": "ZWVF",
    "Harare Airport": "ZWHA", "Bulawayo Airport": "ZWBA",
  };
  const officeCode = portCodes[boe.port_of_entry] || "ZWBB";
  const officeName = `${(boe.port_of_entry || "BEITBRIDGE").toUpperCase()} CUSTOM HOUSE`;
  const modeCode = { Road:"30", Air:"40", Sea:"10", Rail:"20" }[boe.mode_of_transport] || "30";
  const originCode = COUNTRY_CODES[boe.country_of_origin] || "";
  const totalFob = boe.totals?.total_fob_usd || 1;
  const freightUsd = boe.freight_usd || 0;
  const insuranceUsd = boe.insurance_usd || 0;
  const n = (v, d=2) => Number(v||0).toFixed(d);
  const nn = v => Number(v||0);

  const combine = opts.consolidate ?? consolidatePreference();
  const xmlItems = combine ? consolidateLines(boe.line_items, { origin: originCode }).items : (boe.line_items || []);
  const itemsXml = xmlItems.map(item => {
    const fob = nn(item.fob_value_usd);
    const cif = nn(item.cif_value_usd);
    const cifZwg = cif * rbz;
    const dutyAmt = nn(item.customs_duty_usd) * rbz;
    const vatAmt = nn(item.vat_usd) * rbz;
    const codes = boe.asycuda_tax_codes || DEFAULT_TAX_CODES;
    const taxLines = [];
    const pushTax = (key, base, rate, amount) => { if (codes[key]) taxLines.push({ code: codes[key], base, rate, amount }); };
    pushTax("duty", cifZwg, nn(item.duty_rate)*100, dutyAmt);
    pushTax("vat", (nn(item.vat_base_usd) || (cif + nn(item.customs_duty_usd))) * rbz, 15.5, vatAmt);
    if (nn(item.excise_usd) > 0) pushTax("excise", cifZwg, nn(item.excise_rate)*100, nn(item.excise_usd)*rbz);
    if (nn(item.surtax_usd) > 0) pushTax("surtax", cifZwg, nn(item.surtax_rate)*100, nn(item.surtax_usd)*rbz);
    if (nn(item.vehicle_surcharge_usd) > 0) pushTax("vehicle_surcharge", cifZwg, nn(item.vehicle_surcharge_rate)*100, nn(item.vehicle_surcharge_usd)*rbz);
    if (nn(item.presumptive_tax_usd) > 0) pushTax("presumptive_tax", cifZwg, 20, nn(item.presumptive_tax_usd)*rbz);
    const totalTax = taxLines.reduce((t, l) => t + l.amount, 0);
    const taxXml = taxLines.map(l => `      <Taxation_line>
        <Duty_tax_code>${l.code}</Duty_tax_code>
        <Duty_tax_Base>${n(l.base)}</Duty_tax_Base>
        <Duty_tax_rate>${n(l.rate,1)}</Duty_tax_rate>
        <Duty_tax_amount>${n(l.amount)}</Duty_tax_amount>
        <Duty_tax_MP>1</Duty_tax_MP>
      </Taxation_line>`).join("\n");
    const hs = normaliseHS(item.hs_code) || "00000000";
    return `  <Item>
    <Packages>
      <Number_of_packages>${item.quantity||0}</Number_of_packages>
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
      <Country_of_origin_code>${originCode}</Country_of_origin_code>
      <Description_of_goods>${xesc(String(item.description||"").slice(0,70))}</Description_of_goods>
      <Commercial_Description>${xesc(String(item.commercial_description||item.description||"").slice(0,70))}</Commercial_Description>
    </Goods_description>
    <Licence_number>${item.import_licence_required?"REQD":"OGIL"}</Licence_number>
    <Taxation>
      <Item_taxes_amount>${n(totalTax)}</Item_taxes_amount>
      <Item_taxes_mode_of_payment>1</Item_taxes_mode_of_payment>
${taxXml}
    </Taxation>
    <Valuation_item>
      <Weight_itm><Gross_weight_itm>1</Gross_weight_itm><Net_weight_itm>1</Net_weight_itm></Weight_itm>
      <Total_CIF_itm>${n(cifZwg)}</Total_CIF_itm>
      <Statistical_value>${n(cifZwg)}</Statistical_value>
      <Item_Invoice>
        <Amount_national_currency>${n(fob*rbz)}</Amount_national_currency>
        <Amount_foreign_currency>${n(fob)}</Amount_foreign_currency>
        <Currency_code>USD</Currency_code>
        <Currency_rate>${n(rbz)}</Currency_rate>
      </Item_Invoice>
      <item_internal_freight>
        <Amount_foreign_currency>${n(freightUsd*fob/Math.max(totalFob,1))}</Amount_foreign_currency>
        <Currency_code>USD</Currency_code>
        <Currency_rate>${n(rbz)}</Currency_rate>
      </item_internal_freight>
      <item_insurance>
        <Amount_foreign_currency>${n(insuranceUsd*fob/Math.max(totalFob,1))}</Amount_foreign_currency>
        <Currency_code>USD</Currency_code>
        <Currency_rate>${n(rbz)}</Currency_rate>
      </item_insurance>
    </Valuation_item>
  </Item>`;
  }).join("\n");

  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<ASYCUDA>
  <Property>
    <Forms><Number_of_the_form>1</Number_of_the_form><Total_number_of_forms>1</Total_number_of_forms></Forms>
    <Nbers>
      <Total_number_of_items>${xmlItems.length}</Total_number_of_items>
      <Total_number_of_packages>${(boe.line_items||[]).reduce((s,i)=>s+(i.quantity||0),0)}</Total_number_of_packages>
    </Nbers>
    <Date_of_declaration>${dateStr}</Date_of_declaration>
  </Property>
  <Identification>
    <Office_segment>
      <Customs_clearance_office_code>${officeCode}</Customs_clearance_office_code>
      <Customs_Clearance_office_name>${officeName}</Customs_Clearance_office_name>
    </Office_segment>
    <Type>
      <Type_of_declaration>IM</Type_of_declaration>
      <Declaration_gen_procedure_code>4</Declaration_gen_procedure_code>
    </Type>
  </Identification>
  <Traders>
    <Exporter><Exporter_name>${xesc((boe.exporter||"").toUpperCase())}</Exporter_name></Exporter>
    <Consignee><Consignee_name>${xesc((boe.importer||"").toUpperCase())}</Consignee_name></Consignee>
  </Traders>
  <Declarant>
    <Declarant_code>${boe.importer_tin||""}</Declarant_code>
    <Declarant_name>${xesc((boe.importer||"").toUpperCase())}</Declarant_name>
    <Reference><Number>${ref}</Number></Reference>
  </Declarant>
  <General_information>
    <Country>
      <Export><Export_country_code>${originCode}</Export_country_code><Export_country_name>${boe.country_of_origin||""}</Export_country_name></Export>
      <Destination><Destination_country_code>ZW</Destination_country_code><Destination_country_name>Zimbabwe</Destination_country_name></Destination>
    </Country>
    <Value_details>${n(totalFob*rbz)}</Value_details>
  </General_information>
  <Transport>
    <Means_of_transport>
      <Border_information><Identity>ADD</Identity><Nationality>${originCode}</Nationality><Mode>${modeCode}</Mode></Border_information>
    </Means_of_transport>
    <Delivery_terms><Code>CIF</Code><Place>${(boe.port_of_entry||"BEITBRIDGE").toUpperCase()}</Place></Delivery_terms>
    <Location_of_goods>LOC07</Location_of_goods>
  </Transport>
  <Valuation>
    <Total_cost>${n(totalFob*rbz)}</Total_cost>
    <Total_CIF>${n((boe.totals?.total_cif_usd||totalFob)*rbz)}</Total_CIF>
    <Gs_Invoice>
      <Amount_national_currency>${n(totalFob*rbz)}</Amount_national_currency>
      <Amount_foreign_currency>${n(totalFob)}</Amount_foreign_currency>
      <Currency_code>USD</Currency_code>
      <Currency_rate>${n(rbz)}</Currency_rate>
    </Gs_Invoice>
    <Gs_internal_freight>
      <Amount_national_currency>${n(freightUsd*rbz)}</Amount_national_currency>
      <Amount_foreign_currency>${n(freightUsd)}</Amount_foreign_currency>
      <Currency_code>USD</Currency_code>
      <Currency_rate>${n(rbz)}</Currency_rate>
    </Gs_internal_freight>
    <Gs_insurance>
      <Amount_national_currency>${n(insuranceUsd*rbz)}</Amount_national_currency>
      <Amount_foreign_currency>${n(insuranceUsd)}</Amount_foreign_currency>
      <Currency_code>USD</Currency_code>
      <Currency_rate>${n(rbz)}</Currency_rate>
    </Gs_insurance>
  </Valuation>
${itemsXml}
</ASYCUDA>`;
}

function downloadXml(boe, rbzRate, opts) {
  const xml = generateASYCUDAXml(boe, rbzRate, opts);
  const blob = new Blob([xml], { type:"application/xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Lunarae_ASYCUDA_${Date.now().toString().slice(-8)}.xml`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ═══════════════════════════════════════════════════════════════════
   CONSTANTS
   ═══════════════════════════════════════════════════════════════════ */
const STATUS_MAP = {
  CLEAR:            { bg:"#dcfce7", color:"#15803d", dot:"#22c55e" },
  CBCA_REQUIRED:    { bg:"#fef9c3", color:"#a16207", dot:"#eab308" },
  "CBCA+LICENCE":   { bg:"#fff7ed", color:"#c2410c", dot:"#f97316" },
  LICENCE_REQUIRED: { bg:"#fff7ed", color:"#c2410c", dot:"#f97316" },
  PROHIBITED:       { bg:"#fee2e2", color:"#b91c1c", dot:"#ef4444" },
  FLAGGED:          { bg:"#fef3c7", color:"#92400e", dot:"#f59e0b" },
};
const ALERT_MAP = {
  HIGH:   { bg:"#fee2e2", border:"#fca5a5", color:"#991b1b", icon:"⛔" },
  MEDIUM: { bg:"#fff7ed", border:"#fed7aa", color:"#9a3412", icon:"⚠️" },
  INFO:   { bg:"#eff6ff", border:"#bfdbfe", color:"#1e40af", icon:"ℹ️" },
};
const fmtUSD = v => v!=null ? `$${Number(v).toLocaleString("en",{minimumFractionDigits:2,maximumFractionDigits:2})}` : "—";
const fmtPct = v => v!=null ? `${(Number(v)*100).toFixed(1)}%` : "—";

const stages = [
  "Reading shipping documents…",
  "Extracting line items…",
  "Classifying HS codes from knowledge base…",
  "Applying Zimbabwe Tariff Book rates…",
  "Checking SI 122/2017 licences…",
  "Verifying SI 35/2024 CBCA requirements…",
  "Calculating duties & VAT…",
  "Generating compliance advisory…",
  "Finalising ZIMRA CF21…",
];

export {
  normaliseHS, MAX_BATCH, chunkLines, normalizeRows, safeJsonParse, fetchWithRetry, INCOTERMS, PRE_BOARD_TERMS, DELIVERED_TERMS, unclassifiedLine, DEFAULT_TAX_CODES, TAX_FIELDS, summariseBoe, COUNTRY_CODES, generateASYCUDAXml, downloadXml, STATUS_MAP, ALERT_MAP, fmtUSD, fmtPct, stages,
};
