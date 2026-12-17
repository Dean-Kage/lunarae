import { useState, useRef, useCallback, useEffect } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import ClassificationReviewModal from "../components/review/ClassificationReviewModal.jsx";
import ProcessingProgress from "../components/processing/ProcessingProgress.jsx";
import InvoiceReviewGrid from "../components/invoice/InvoiceReviewGrid.jsx";
import ReadinessScore from '../components/invoice/ReadinessScore.jsx'
import { consolidateLines, consolidatePreference, setConsolidatePreference } from "../features/boe/consolidate.js";
import ConsolidationPanel from "../features/boe/ConsolidationPanel.jsx";
import RepairSuggestions from '../components/invoice/RepairSuggestions.jsx'
import DebugPanel from '../components/invoice/DebugPanel.jsx'
import DocumentTimeline from '../components/invoice/DocumentTimeline.jsx'

/* Duty, VAT, excise, surtax, CBCA, licences and prohibitions all come from the server
   (SI 203/2022 tariff + supplied SIs). This page no longer holds its own HS table: the
   local 236-code table used to override the server's rates and controls (defect D2). */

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

/* ═══════════════════════════════════════════════════════════════════
   MAIN COMPONENT
   ═══════════════════════════════════════════════════════════════════ */
export default function LunaraeV2({ onNavigate }) {
  const [docText, setDocText]     = useState("");
  const [fileName, setFileName]   = useState("");
  const [entryType, setEntryType] = useState("Home Consumption");
  const [transport, setTransport] = useState("Road");
  const [rbzRate, setRbzRate]     = useState("13.50");
  const [portEntry, setPortEntry] = useState("Beitbridge");
  const [incoterm, setIncoterm]             = useState("");   // Incoterm printed on the invoice
  const [incotermAuto, setIncotermAuto]     = useState(false); // true = read from the invoice text, re-read for each run
  const [incotermNote, setIncotermNote]     = useState("");
  const [incotermPrompt, setIncotermPrompt] = useState(null);  // { rows, candidates, ambiguous } — asks the user
  const [incotermPick, setIncotermPick]     = useState("");
  // Invoice language (server/invoice/translate.js): detected locally; translated only on request
  const [docLanguage, setDocLanguage]   = useState(null);
  const [originalText, setOriginalText] = useState("");
  const [translatedFrom, setTranslatedFrom] = useState("");
  const [translating, setTranslating]   = useState(false);
  const taxCodesRef = useRef(DEFAULT_TAX_CODES);
  useEffect(() => {
    fetch("/api/process/asycuda-tax-codes", { credentials: "include" })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d && d.duty && d.vat) taxCodesRef.current = { ...DEFAULT_TAX_CODES, ...d }; })
      .catch(() => {});
  }, []);
  const [freightInput, setFreightInput]     = useState("");   // USD, freight shown on the invoice (D4)
  const [docFreightInput, setDocFreightInput] = useState(""); // USD, freight on the AWB / B/L / road manifest
  const [insuranceInput, setInsuranceInput] = useState("");   // USD, premium from the certificate (D4)
  const [chargesInput, setChargesInput]     = useState("");   // EXW/FCA/FAS: charges until on board
  const [postImportInput, setPostImportInput] = useState(""); // D-terms: costs inside Zimbabwe
  const [dutiesInPriceInput, setDutiesInPriceInput] = useState(""); // DDP: ZW duties in the price
  const [taxClearance, setTaxClearance]     = useState("");   // "yes" | "no" | "" (ITF 263)
  const [origin, setOrigin]                 = useState("");   // country of origin (D4)
  // Parties read from the invoice text (server/invoice/parties.js); editable; blank → "SEE INVOICE"
  const [importerName, setImporterName]     = useState("");
  const [exporterName, setExporterName]     = useState("");
  const [exporterCountry, setExporterCountry] = useState(""); // ISO-2, only to hint at origin
  const [partiesNote, setPartiesNote]       = useState("");
  // Route into Zimbabwe (server/customs/entryRoute.js). The declaration keeps ONE mode — at the border;
  // routeLegs (e.g. ["Sea","Road"]) tells the valuation the main carriage was by sea.
  const [routeSuggestion, setRouteSuggestion] = useState(null);
  const [routeLegs, setRouteLegs]           = useState([]);
  const [routeNote, setRouteNote]           = useState("");
  const portTouchedRef = useRef(false);
  const transportTouchedRef = useRef(false);
  /* Shipment file this BOE is for (optional). Sent with the save only — not used in any calculation. */
  const [shipmentId, setShipmentId] = useState(() => new URLSearchParams(window.location.search).get("shipment") || "");
  const [shipmentFiles, setShipmentFiles] = useState([]);
  const shipmentIdRef = useRef(shipmentId);
  useEffect(() => { shipmentIdRef.current = shipmentId; }, [shipmentId]);
  const [loading, setLoading]     = useState(false);
  const [stageIdx, setStageIdx]   = useState(0);
  const [result, setResult]       = useState(null);
  const [error, setError]         = useState(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [xmlLoading, setXmlLoading] = useState(false);
  // Combine lines with the same tariff code into one ASYCUDA item (features/boe/consolidate.js; owner-approved 2026-12-17)
  const [combineLines, setCombineLines] = useState(consolidatePreference);
  const [reviewItem, setReviewItem] = useState(null); // { item, index }
  const [dragging, setDragging]   = useState(false);
  const [showWsModal, setShowWsModal] = useState(false);
  const [wsForm, setWsForm]         = useState({ importer: '', exporter: '', invoice_number: '', transport_mode: '' });
  const [wsSaving, setWsSaving]     = useState(false);
  const [wsSuccess, setWsSuccess]   = useState(null); // { worksheet_id, redirect }
  const [view, setView]           = useState("input");
  const [fileLoading, setFileLoading] = useState(false);
  const [fileWarning, setFileWarning] = useState("");
  const [progress, setProgress]   = useState(null);  // null | {step,text,pct,chunk,totalChunks,retries,detail}
  const [queuedJob, setQueuedJob] = useState(null);  // null | {jobId,status,total,processed}
  const fileRef = useRef();
  const timerRef = useRef();
  const [mobParams, setMobParams] = useState(false);
  const [reviewData, setReviewData]         = useState(null);   // parsed invoice rows for review
  const [confirmedRows, setConfirmedRows]   = useState(null);   // rows confirmed from review grid
  const [ingestData, setIngestData]         = useState(null);   // intelligence data from /api/invoice/ingest

  const { user } = useAuth();

  /* ── Reopen a saved BOE placed in sessionStorage by BoeHistory ── */
  useEffect(() => {
    const stored = sessionStorage.getItem("lunarae_reopen_boe");
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        setResult(parsed);
        setView("results");
      } catch {}
      sessionStorage.removeItem("lunarae_reopen_boe");
    }
  }, []);

  /* ── Fetch live RBZ rate from admin-managed exchange_rates table ── */
  useEffect(() => {
    fetch("/api/intelligence/rbz/USD", { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        const mid = data?.rate?.mid_rate ?? data?.rate?.sell_rate;
        if (mid && parseFloat(mid) > 0) setRbzRate(String(parseFloat(mid).toFixed(2)));
      })
      .catch(() => {});
  }, []);

  /* ── Open shipment files for the "Shipment file" picker ── */
  useEffect(() => {
    fetch("/api/shipments", { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d && Array.isArray(d.shipments)) setShipmentFiles(d.shipments.filter(s => s.current_status !== "delivered")); })
      .catch(() => {});
  }, []);

  /* ── Fire-and-forget BOE save after generation ─────────────────── */
  function saveBoeAsync(finalResult, rbzRateValue) {
    if (!user?.company_id) return;
    try {
      const xml = generateASYCUDAXml(finalResult, rbzRateValue);
      fetch("/api/boes", {
        method: "POST",
        credentials: 'include',
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          importer:      finalResult.importer      || "",
          exporter:      finalResult.exporter      || "",
          total_duty:    finalResult.totals?.total_customs_duty_usd    || 0,
          total_vat:     finalResult.totals?.total_vat_usd             || 0,
          total_payable: finalResult.totals?.total_duty_payable_usd    || 0,
          xml_data:      xml,
          result_json:   JSON.stringify(finalResult),
          ...(shipmentIdRef.current ? { shipment_id: Number(shipmentIdRef.current) } : {}),
        }),
      }).catch(() => {}); // swallow errors — save is best-effort
    } catch {}
  }

  useEffect(() => {
    if (loading) {
      setStageIdx(0);
      timerRef.current = setInterval(() => setStageIdx(i => Math.min(i+1, stages.length-1)), 1200);
    } else clearInterval(timerRef.current);
    return () => clearInterval(timerRef.current);
  }, [loading]);

  useEffect(() => {
    if (originalText || docText.trim().length < 40) { setDocLanguage(null); return; }
    const t = setTimeout(() => {
      fetch("/api/invoice/detect-language", { method:"POST", credentials:"include", headers:{ "Content-Type":"application/json" }, body: JSON.stringify({ text: docText.slice(0, 20000) }) })
        .then(r => r.ok ? r.json() : null).then(d => setDocLanguage(d)).catch(() => {});
    }, 700);
    return () => clearTimeout(t);
  }, [docText, originalText]);

  const translateDoc = async () => {
    setTranslating(true); setFileWarning("");
    try {
      const r = await fetch("/api/invoice/translate", { method:"POST", credentials:"include", headers:{ "Content-Type":"application/json" }, body: JSON.stringify({ text: docText }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `Translation failed (${r.status})`);
      setOriginalText(docText); setTranslatedFrom(d.from?.name || "another language");
      setDocText(d.text); setDocLanguage(null);
      setFileWarning((d.warnings || []).join(" · "));
      // Re-read the translated text into the review grid
      const pr = await fetch("/api/invoice/parse", { method:"POST", credentials:"include", headers:{ "Content-Type":"application/json" },
        body: JSON.stringify({ text: d.text, tables: [], method: "translated", filename: fileName }) });
      if (pr.ok) {
        const pd = await pr.json();
        if (pd.rows && pd.rows.length > 0) { setReviewData({ ...pd, filename: fileName }); setView("review"); }
      }
    } catch (e) { setFileWarning(e.message); }
    setTranslating(false);
  };

  /* Incoterm + exporter/importer from the invoice text, as soon as it is loaded. Shown in the sidebar;
     the user can change any of them. Nothing is guessed — a field not printed on the invoice stays blank. */
  const readHeader = useCallback(async (text) => {
    if (!text || !text.trim()) return null;
    try {
      const r = await fetch('/api/process/invoice-header', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      if (!r.ok) return null;
      const d = await r.json();
      const det = d.incoterm;
      // a term the user picked by hand is kept
      if (det && det.incoterm && (!incotermRef.current || incotermAutoRef.current)) {
        setIncoterm(det.incoterm); setIncotermAuto(true);
        setIncotermNote(`Read from the invoice: "${det.match}"`);
      }
      const rt = d.route || null;
      setRouteSuggestion(rt);
      if (rt && (rt.portOfEntry || rt.borderMode)) {
        const auto = [];
        if (rt.portOfEntry && !portTouchedRef.current) { setPortEntry(rt.portOfEntry); auto.push("port"); }
        if (rt.borderMode && !transportTouchedRef.current) { setTransport(rt.borderMode); auto.push("mode"); }
        if (auto.length) { setRouteLegs(rt.legs || []); setRouteNote(rt.confidence === "high" ? "Suggested from the invoice — change if the goods come another way" : "Suggested from the invoice — several routes are common, please confirm"); }
      }
      const p = d.parties || {};
      setImporterName(p.importer?.name || "");
      setExporterName(p.exporter?.name || "");
      setExporterCountry(p.exporter?.country || "");
      const got = [p.importer && "importer", p.exporter && "exporter"].filter(Boolean);
      setPartiesNote(got.length ? `Read from the invoice: ${got.join(" and ")} — check before saving` : "");
      return p;
    } catch { return null; }
  }, []);
  const incotermRef = useRef(incoterm);
  const incotermAutoRef = useRef(incotermAuto);
  useEffect(() => { incotermRef.current = incoterm; incotermAutoRef.current = incotermAuto; }, [incoterm, incotermAuto]);

  const handleFile = useCallback(async (f) => {
    if (!f) return;
    setImporterName(""); setExporterName(""); setExporterCountry(""); setPartiesNote("");
    setRouteSuggestion(null); setRouteLegs([]); setRouteNote(""); portTouchedRef.current = false; transportTouchedRef.current = false;
    setFileName(f.name); setFileWarning(""); setFileLoading(true);
    setOriginalText(""); setTranslatedFrom("");
    setReviewData(null); setConfirmedRows(null); setIngestData(null); setView("input");

    const ext = f.name.split('.').pop().toLowerCase();
    const NEW_FORMATS = ['xlsx','xls','csv','jpg','jpeg','png','tiff','tif','webp','heic','heif'];
    const isNewFormat = NEW_FORMATS.includes(ext);

    try {
      let extractedText = '';
      let parsePayload  = null;

      if (isNewFormat) {
        // ── New cascading extractor for Excel / images ─────────────────────
        const fd = new FormData();
        fd.append("file", f);
        const res  = await fetch("/api/invoice/extract", { method:"POST", body:fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Extraction failed");
        if (data.warnings?.length) setFileWarning(data.warnings.join(' · '));
        if (data.text) { extractedText = data.text; setDocText(data.text); }
        parsePayload = { text: data.text || '', tables: data.tables || [], method: data.method || '', filename: f.name };

      } else if (f.type==="text/plain" || ext === "txt") {
        extractedText = await f.text();
        setDocText(extractedText);
        parsePayload = { text: extractedText, tables: [], method: 'plaintext', filename: f.name };

      } else if (ext === "xml") {
        extractedText = await f.text();
        setDocText(extractedText);
        // XML is not an invoice — skip parse

      } else {
        // ── PDF / DOCX — use the invoice extractor (cascading) ────────────
        const fd = new FormData();
        fd.append("file", f);
        const res  = await fetch("/api/invoice/extract", { method:"POST", body:fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Extraction failed");
        if (data.warnings?.length) setFileWarning(data.warnings.join(' · '));
        if (data.text) { extractedText = data.text; setDocText(data.text); }
        parsePayload = { text: data.text || '', tables: data.tables || [], method: data.method || 'pdf_embedded', filename: f.name };
      }

      if (extractedText && ext !== "xml") readHeader(extractedText); // non-blocking

      // ── Parse to structured rows — always go through Review ───────────
      if (parsePayload) {
        try {
          const pr = await fetch("/api/invoice/parse", {
            method: "POST",
            credentials: 'include',
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(parsePayload),
          });
          if (pr.ok) {
            const pd = await pr.json();
            // Always show review when we get any rows (including reviewRequired ones)
            if (pd.rows && pd.rows.length > 0) {
              setReviewData({ ...pd, filename: f.name });
              setView("review");
              // Fire intelligence enrichment (non-blocking; shows readiness + repair suggestions)
              const fd2 = new FormData()
              fd2.append('file', f)
              fetch('/api/invoice/ingest', {
                method: 'POST',
                credentials: 'include',
                body: fd2,
              })
                .then(r => r.ok ? r.json() : null)
                .then(d => { if (d?.uploadId) setIngestData(d) })
                .catch(() => {})
            } else {
              setFileWarning("No product rows detected. Paste invoice text and try again.");
            }
          }
        } catch (parseErr) {
          // Non-fatal — user can still generate BOE from pasted text
          console.warn('[handleFile] Parse failed:', parseErr.message);
        }
      }

    } catch (e) {
      setFileWarning(`Could not read file: ${e.message}. Paste text manually.`);
    } finally {
      setFileLoading(false);
    }
  }, []);

  /* ── Run analysis — 4-path routing based on parsed item count ── */
  const run = useCallback(async (rowsOverride = null, incotermOverride = null) => {
    if (!docText.trim() && !rowsOverride) return;
    // Incoterm: as selected; otherwise read from the invoice text; otherwise ask — never assumed
    let term = incotermOverride || (incotermAuto ? "" : incoterm);
    if (!term) {
      let det = null;
      try {
        const r = await fetch('/api/process/detect-incoterm', {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: docText }),
        });
        if (r.ok) det = await r.json();
      } catch { det = null; }
      if (det && det.incoterm) {
        term = det.incoterm;
        setIncoterm(term); setIncotermAuto(true);
        setIncotermNote(`Read from the invoice: "${det.match}"`);
      } else {
        setIncotermPick((det && det.candidates && det.candidates[0]) || "");
        setIncotermPrompt({ rows: rowsOverride, candidates: (det && det.candidates) || [], ambiguous: !!(det && det.ambiguous) });
        return;
      }
    }
    // Pasted text (no file load): read the parties now if none are filled in
    let impName = importerName.trim(), expName = exporterName.trim();
    if (!impName && !expName && docText.trim()) {
      const p = await readHeader(docText);
      impName = p?.importer?.name || ""; expName = p?.exporter?.name || "";
    }
    setLoading(true);
    setResult(null);
    setError(null);
    setView("results");
    setProgress(null);
    setQueuedJob(null);

    let queueModeActive = false;

    try {
      let   parsedLines;

      if (rowsOverride) {
        // Confirmed rows from the Invoice Review Grid — use directly
        parsedLines = normalizeRows(rowsOverride);
      } else {
        // Text-paste workflow: send to server for parsing
        const parseRes = await fetch("/api/invoice/parse", {
          method:  "POST",
          credentials: 'include',
          headers: { "Content-Type": "application/json" },
          body:    JSON.stringify({ text: docText, tables: [], method: "plaintext", filename: "" }),
        });
        if (!parseRes.ok) throw new Error("Server failed to parse invoice text");
        const pd = await parseRes.json();
        parsedLines = normalizeRows(pd.rows || []);
        if (parsedLines.length === 0) {
          throw new Error("No product rows detected. Paste invoice text and try again, or upload a file.");
        }
      }

      const totalItems   = parsedLines.length;
      const totalInvoice = parsedLines.reduce((s, l) => s + l.value, 0);
      const originIso    = COUNTRY_CODES[origin] || "";
      setProgress({ step: 'value', text: 'Working out the customs value (Incoterm, freight, insurance)…', pct: 3 });
      const valuation = await fetchWithRetry('/api/process/valuation', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceTotal: totalInvoice, incoterm: term, mode: routeLegs.includes("Sea") ? "Sea" : transport, origin: originIso,
          chargesToOnBoard: chargesInput, invoiceFreight: freightInput, transportDocFreight: docFreightInput,
          insurance: insuranceInput, postImportationCosts: postImportInput, dutiesInPrice: dutiesInPriceInput,
        }),
      });
      const taxClearanceFlag = taxClearance === "yes" ? true : taxClearance === "no" ? false : null;
      const basis   = { warnings: valuation.warnings || [], taxClearance: taxClearanceFlag };
      // Sent with every pricing request so each line is valued the same way
      const pricing = { fobFactor: valuation.fobFactor, freightShare: valuation.freightShare, insuranceShare: valuation.insuranceShare, taxClearance: taxClearanceFlag, origin: originIso };
      const totalFob = valuation.fob;
      const header = {
        entry_type: entryType, importer: impName || "SEE INVOICE", importer_tin: "",
        exporter: expName || "SEE INVOICE", country_of_origin: origin,
        port_of_entry: portEntry, mode_of_transport: transport, transport_route: routeLegs.length > 1 ? routeLegs.join(" → ") : "",
        incoterm: valuation.incoterm,
        freight_usd: valuation.freight, insurance_usd: valuation.insurance,
        freight_source: valuation.sources?.freight, insurance_source: valuation.sources?.insurance,
        valuation, valuation_basis: basis, pricing,
        asycuda_tax_codes: taxCodesRef.current,
        compliance_alerts: [], ready_to_register: false,
      };
      const totalsStub = {
        total_invoice_usd: +totalInvoice.toFixed(2),
        total_fob_usd: valuation.fob,
        total_cif_usd: valuation.vdp,
        total_customs_duty_usd: 0, total_vat_usd: 0, total_duty_payable_usd: 0, total_duty_payable_zwg: 0,
      };
      let   finalResult = null;

      console.log(`[BOE] Rows: ${totalItems} items | FOB: ${totalFob.toFixed(2)}`);

      if (totalItems > 1000) {
        // ── PATH A: QUEUE MODE (>1000 items) ────────────────────────────────
        console.log(`[BOE] MODE: Queue Processing → /api/process/queue (${totalItems} items)`);
        queueModeActive = true;
        setProgress({ step: 'queue', text: `Submitting ${totalItems} items to processing queue…`, pct: 5 });

        const queueData = await fetchWithRetry('/api/process/queue', {
          method:  'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ items: parsedLines, context: { ...pricing, entryType, transport, portEntry, rbzRate } }),
        });

        setQueuedJob({ jobId: queueData.jobId, status: 'queued', total: totalItems, processed: 0 });
        setProgress({ step: 'queue', text: `${totalItems} items queued — processing in background`, pct: 100 });

        const pollTimer = setInterval(async () => {
          try {
            const jobData = await fetchWithRetry(`/api/process/jobs/${queueData.jobId}`, {
              credentials: 'include',
            });
            const job = jobData.job;
            const pct = job.total_items > 0 ? Math.round((job.processed_items / job.total_items) * 100) : 0;
            setQueuedJob({ jobId: job.id, status: job.status, total: job.total_items, processed: job.processed_items });
            setProgress({ step: 'queue', text: `Queue: ${job.status} — ${job.processed_items}/${job.total_items} items`, pct });

            if (job.status === 'done' || job.status === 'partial') {
              clearInterval(pollTimer);
              if (job.result_json?.line_items) {
                const assembled = {
                  ...header,
                  line_items: job.result_json.line_items,
                  totals: totalsStub,
                  boe_notes: `Queue job ${job.id}: ${job.processed_items}/${totalItems} items processed.`,
                };
                const enriched = summariseBoe(assembled, rbzRate, basis);
                setResult(enriched);
                setQueuedJob(null);
                saveBoeAsync(enriched, rbzRate);
              }
              setLoading(false);
              setProgress(null);
            } else if (job.status === 'failed') {
              clearInterval(pollTimer);
              setError('Queue job failed: ' + (job.error_message || 'Unknown error'));
              setLoading(false);
              setProgress(null);
            }
          } catch {}
        }, 5000);

      } else if (totalItems > 20) {
        // ── PATH B: PARALLEL HYBRID (21 … 1000 items) ───────────────────────
        console.log(`[BOE] MODE: Parallel Hybrid → /api/process/classify-items (${totalItems} items)`);
        const chunks      = chunkLines(parsedLines);
        const totalChunks = chunks.length;
        const MAX_WORKERS    = 5;
        const MAX_CHUNK_ATTEMPTS = 3;

        const allItems    = [];
        let   completed   = 0;
        let   totalRetries = 0;

        setProgress({ step: 'classify', text: `Processing ${totalItems} items in ${totalChunks} batches…`, pct: 2, chunk: 0, totalChunks });

        for (let wave = 0; wave < totalChunks; wave += MAX_WORKERS) {
          const waveChunks = chunks.slice(wave, wave + MAX_WORKERS);

          const waveResults = await Promise.allSettled(
            waveChunks.map(async (chunk) => {
              for (let attempt = 1; attempt <= MAX_CHUNK_ATTEMPTS; attempt++) {
                try {
                  const data = await fetchWithRetry('/api/process/classify-items', {
                    method:  'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body:    JSON.stringify({ items: chunk, context: { ...pricing, rbzRate } }),
                  }, 1);
                  return data.line_items || [];
                } catch {
                  totalRetries++;
                  if (attempt >= MAX_CHUNK_ATTEMPTS) throw new Error(`Chunk failed after ${MAX_CHUNK_ATTEMPTS} attempts`);
                  await new Promise(r => setTimeout(r, attempt * 2000));
                }
              }
            })
          );

          waveResults.forEach((r, wi) => {
            if (r.status === 'fulfilled') allItems.push(...(r.value || []));
            else waveChunks[wi].forEach(it => allItems.push(unclassifiedLine(it, `batch ${wave + wi + 1} failed after ${MAX_CHUNK_ATTEMPTS} attempts`)));  // D6: never dropped
          });
          completed += waveChunks.length;
          setProgress({
            step: 'classify',
            text: `Classifying — ${completed}/${totalChunks} batches done`,
            pct:  Math.round(2 + (completed / totalChunks) * 90),
            chunk: completed, totalChunks,
            retries: totalRetries,
            detail: `${allItems.length} of ${totalItems} items classified`,
          });
        }

        finalResult = {
          ...header,
          line_items: allItems,
          totals: totalsStub,
          boe_notes: `Parallel hybrid: ${allItems.length} items, ${totalChunks} batches, ${totalRetries} retries.`,
        };

      } else if (totalItems > 0) {
        // ── PATH C: HYBRID CLASSIFICATION (1 … MAX_BATCH structured items) ──
        console.log(`[BOE] MODE: Hybrid Classification → /api/process/classify-items (${totalItems} items, single batch)`);
        setProgress({ step: 'classify', text: `Classifying ${totalItems} items via Zimbabwe Customs Engine…`, pct: 30 });

        const data = await fetchWithRetry('/api/process/classify-items', {
          method:  'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({
            items:   parsedLines,
            context: { ...pricing, rbzRate },
          }),
        });

        finalResult = {
          ...header,
          line_items: data.line_items || [],
          totals: totalsStub,
          boe_notes: `Hybrid classification: ${totalItems} items via Zimbabwe Customs Engine (SI 203/2022 tariff + SI controls). No AI used.`,
        };

      } else {
        // ── PATH D: NO STRUCTURED ITEMS DETECTED ────────────────────────────
        console.log(`[BOE] MODE: Undetected — 0 items parsed from ${docText.length} chars. Aborting (AI full-BOE fallback removed).`);
        throw new Error(
          "No line items could be detected in your document.\n\n" +
          "The engine tried multiple formats (space-separated, pipe-separated, tab-separated) but could not extract product rows.\n\n" +
          "Please format each item as one of:\n" +
          "  • Description   Qty   Value\n" +
          "  • Description | Qty | Value\n" +
          "  • No. Description HS-Code Qty Value\n\n" +
          "Paste the formatted text and try again."
        );
      }

      if (finalResult && !finalResult.parse_error) {
        setProgress({ step: 'done', text: 'Totalling duties and checks…', pct: 98 });
        finalResult = summariseBoe(finalResult, rbzRate, basis);
        setResult(finalResult);
        saveBoeAsync(finalResult, rbzRate);
      }

    } catch (e) {
      console.error('[BOE] Processing error:', e.message);
      setError(e.message);
    } finally {
      if (!queueModeActive) {
        setLoading(false);
        setProgress(null);
      }
    }
  }, [docText, entryType, transport, portEntry, rbzRate, incoterm, incotermAuto, freightInput, docFreightInput, insuranceInput, chargesInput, postImportInput, dutiesInPriceInput, taxClearance, origin, importerName, exporterName, readHeader, routeLegs]);

  /* ── Handle approved HS propagation back to live session ─────────────────── */
  async function handleClassificationApproved(index, approvedHs) {
    if (index == null || !approvedHs || !result?.line_items?.[index]) return;
    const old = result.line_items[index];
    const item = {
      no: old.line_no, desc: old.description, qty: old.quantity, value: old.fob_value_usd,
      unit: old.unit, hs: normaliseHS(approvedHs),
    };
    // value sent is the line's FOB, so no Incoterm conversion again (fobFactor 1)
    const ctx = { ...(result.pricing || {}), fobFactor: 1 };
    let repriced = null, failure = null;
    try {
      const data = await fetchWithRetry('/api/process/reprice-items', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [item], context: ctx }),
      }, 2);
      repriced = data.line_items?.[0] || null;
    } catch (e) { failure = e.message; }
    setResult(prev => {
      if (!prev?.line_items) return prev;
      const updated = prev.line_items.map((it, idx) => {
        if (idx !== index) return it;
        if (repriced) return { ...it, ...repriced, line_no: it.line_no, _hs_approved: true, original_ai_hs: it.original_ai_hs || it.hs_code, approved_hs: item.hs };
        // Could not re-price: keep the line but make it impossible to miss
        return { ...it, hs_code: approvedHs, _hs_approved: true, review_required: true, compliance_status: "FLAGGED",
                 duty_warnings: [...(it.duty_warnings || []), `HS changed to ${approvedHs} but rates were NOT recalculated (${failure || 'error'}) — re-run the BOE`] };
      });
      const next = summariseBoe({ ...prev, line_items: updated }, rbzRate, prev.valuation_basis || {});
      saveBoeAsync(next, rbzRate);
      return next;
    });
  }

  /* ── Save as Worksheet ────────────────────────────────────────────────────── */
  async function saveAsWorksheet() {
    if (!result?.line_items?.length) return;
    setWsSaving(true);
    setWsSuccess(null);
    try {
      const r = await fetch('/api/worksheets/from-classification', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          line_items: result.line_items,
          shipment: {
            importer:       wsForm.importer    || result.importer,
            exporter:       wsForm.exporter    || result.exporter,
            invoice_number: wsForm.invoice_number,
            transport_mode: wsForm.transport_mode || transport.toLowerCase(),
            currency: 'USD',
          },
        }),
      });
      const d = await r.json();
      if (r.ok) {
        setWsSuccess({ worksheet_id: d.worksheet_id, redirect: d.redirect });
        setShowWsModal(false);
      } else {
        alert('Could not save worksheet: ' + (d.error || 'Unknown error'));
      }
    } catch (e) {
      alert('Could not save worksheet: ' + e.message);
    } finally {
      setWsSaving(false);
    }
  }

  const readyColor = result?.ready_to_register ? "#22c55e" : "#f59e0b";

  return (
    <>
    <div style={{ fontFamily:"'Inter',-apple-system,sans-serif", background:"#080d18", minHeight:"100vh", color:"#e2e8f0", display:"flex", flexDirection:"column" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap');
        *{box-sizing:border-box;margin:0;padding:0}
        ::-webkit-scrollbar{width:4px;height:4px}
        ::-webkit-scrollbar-track{background:#0f1729}
        ::-webkit-scrollbar-thumb{background:#334155;border-radius:4px}
        ::-webkit-scrollbar-thumb:hover{background:#eab308}
        .ls{background:#0f1729;border:1px solid #1e2d47;border-radius:8px;color:#e2e8f0;font-family:inherit;font-size:13px;padding:9px 12px;outline:none;width:100%;transition:border-color .15s}
        .ls:focus{border-color:#eab308}
        .lb{border:none;border-radius:10px;padding:11px 18px;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer;transition:all .15s;display:inline-flex;align-items:center;gap:7px}
        .lb:disabled{opacity:.5;cursor:not-allowed}
        .lb:hover:not(:disabled){transform:translateY(-1px);filter:brightness(1.1)}
        .lp{background:linear-gradient(135deg,#eab308,#ca8a04);color:#0a0f1e}
        .lg2{background:#0f1729;border:1px solid #1e2d47;color:#94a3b8}
        .lg2:hover:not(:disabled){border-color:#eab308;color:#eab308;transform:none;filter:none}
        .lx{background:linear-gradient(135deg,#3b82f6,#2563eb);color:#fff}
        .lpdf{background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff}
        .lcard{background:#0d1525;border:1px solid #1e2d47;border-radius:14px;padding:20px}
        .lsm{background:#0d1525;border:1px solid #1e2d47;border-radius:10px;padding:14px 16px}
        .stat{background:#0d1525;border:1px solid #1e2d47;border-radius:12px;padding:16px;text-align:center}
        .tab{background:transparent;border:1px solid #1e2d47;border-radius:8px;color:#64748b;font-family:inherit;font-size:12px;font-weight:500;padding:7px 14px;cursor:pointer;transition:all .15s}
        .tab.on{background:#0d1525;border-color:#eab308;color:#eab308}
        .tab:hover:not(.on){border-color:#334155;color:#94a3b8}
        .pulse{animation:pulse 2s infinite}
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:.5}}
        .spin{animation:spin .7s linear infinite}
        @keyframes spin{to{transform:rotate(360deg)}}
        .fadeup{animation:fadeUp .35s ease forwards}
        @keyframes fadeUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
        .dot{width:7px;height:7px;border-radius:50%;display:inline-block}
        .g2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
        .g3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}
        .g4{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
        .tdoc{background:#FFFFFF;border:1px solid #E8EAED;border-radius:10px;color:#0F172A;font-family:'JetBrains Mono',monospace;font-size:11.5px;padding:12px 14px;resize:vertical;outline:none;width:100%;min-height:140px;line-height:1.7;transition:border-color .15s}
        .tdoc:focus{border-color:#4F46E5}
        .dz{border:1.5px dashed #1e2d47;border-radius:12px;padding:24px 16px;text-align:center;cursor:pointer;transition:all .2s}
        .dz:hover,.dz.drag{border-color:#eab308;background:rgba(234,179,8,.04)}
        tr.irow:hover{background:rgba(234,179,8,.04)!important}
        .hz{border:none;border-top:1px solid #1e2d47;margin:8px 0}
        .mob-params-btn{display:none}
        .mob-close-btn{display:none}
        @media(max-width:768px){
          .mlayout{grid-template-columns:1fr!important}
          .sdbk{position:fixed!important;top:0;left:0;bottom:0;width:300px;max-width:88vw;z-index:500;transform:translateX(-100%);transition:transform .28s cubic-bezier(.4,0,.2,1)}
          .sdbk.mob-open{transform:translateX(0)!important;box-shadow:4px 0 40px rgba(0,0,0,.7)!important}
          .g4{grid-template-columns:1fr 1fr}
          .g3{grid-template-columns:1fr 1fr}
          .hm{display:none!important}
          .mob-params-btn{display:inline-flex!important}
          .mob-close-btn{display:flex!important}
          .ls{min-height:44px}
        }
        @media(max-width:480px){
          .g2{grid-template-columns:1fr}
          .g3{grid-template-columns:1fr}
          .si-badge{display:none!important}
        }
      `}</style>

      {/* Nav */}
      <nav style={{ background:"#0a0f1e", borderBottom:"1px solid #1e2d47", padding:"0 20px", height:54, display:"flex", alignItems:"center", gap:12, position:"sticky", top:0, zIndex:100 }}>
        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
          
          {/* Updated Logo Wrapper with Image */}
          <div style={{ 
            width:30, 
            height:30, 
            borderRadius:8, 
            background:"#ffffff", // Swapped from gold gradient to white so your logo pops on the dark theme
            display:"flex", 
            alignItems:"center", 
            justifyContent:"center",
            overflow:"hidden" // Keeps the logo image cleanly clipped inside the 8px rounded corners
          }}>
            <img 
              src="/media/lunaraeai_logo.png" 
              alt="Lunarae AI Logo" 
              style={{ 
                width: '100%', 
                height: '100%', 
                objectFit: 'cover' 
              }} 
            />
          </div>

          <div>
            <div style={{ fontSize:15, fontWeight:700, color:"#eab308", letterSpacing:".04em", lineHeight:1 }}>Lunarae</div>
            <div style={{ fontSize:9, color:"#475569", letterSpacing:".12em", textTransform:"uppercase", lineHeight:1.2 }}>BOE Intelligence</div>
          </div>
        </div>
        <div style={{ flex:1 }}/>
        {onNavigate && (
          <button className="lb lg2" onClick={() => onNavigate("home")} style={{ fontSize:11, padding:"7px 13px" }}>
            ← Dashboard
          </button>
        )}
        {onNavigate && (
          <button className="lb lp" onClick={() => onNavigate("boe_workspace")} title="Open the new, lighter BOE workspace" style={{ fontSize:11, padding:"7px 13px" }}>
            Try the new workspace ✨
          </button>
        )}
        {result && (
          <>
            <button className="lb lx hm" onClick={()=>{setXmlLoading(true);try{downloadXml(result,rbzRate,{consolidate:combineLines})}finally{setXmlLoading(false)}}} disabled={xmlLoading} style={{ fontSize:11, padding:"7px 13px" }}>
              {xmlLoading?"…":"↓"} ASYCUDA XML
            </button>
          </>
        )}
        <div className="si-badge" style={{ background:"rgba(234,179,8,.1)", border:"1px solid rgba(234,179,8,.25)", borderRadius:20, padding:"4px 12px", fontSize:10, color:"#eab308", letterSpacing:".06em", whiteSpace:"nowrap" }}>
          SI 203/2022 tariff · SI 59/2026 controls
        </div>
      </nav>

      {/* Mobile overlay backdrop */}
      {mobParams && (
        <div onClick={()=>setMobParams(false)} style={{ position:"fixed", inset:0, zIndex:490, background:"rgba(0,6,20,.65)", backdropFilter:"blur(2px)", WebkitBackdropFilter:"blur(2px)" }}/>
      )}

      {/* Layout */}
      <div className="mlayout" style={{ display:"grid", gridTemplateColumns:"300px 1fr", flex:1, minHeight:0 }}>

        {/* Sidebar */}
        <aside className={`sdbk${mobParams?" mob-open":""}`} style={{ background:"#0a0f1e", borderRight:"1px solid #1e2d47", padding:"20px 16px", overflowY:"auto", display:"flex", flexDirection:"column", gap:18 }}>
          {/* Mobile close button */}
          <div className="mob-close-btn" style={{ justifyContent:"flex-end", marginBottom:2, marginTop:-4 }}>
            <button onClick={()=>setMobParams(false)} style={{ background:"none", border:"1px solid #1e2d47", borderRadius:8, color:"#94a3b8", fontSize:16, lineHeight:1, padding:"4px 10px", cursor:"pointer" }}>✕</button>
          </div>
          {/* Parameters */}
          <div>
            <div style={{ fontSize:9, fontWeight:700, letterSpacing:".14em", textTransform:"uppercase", color:"#eab308", marginBottom:12 }}>Entry Parameters</div>
            <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
              {[["Entry Type",["Home Consumption","Transit","Warehousing","Temporary Import","Export"],entryType,setEntryType],
                ["Mode of Transport (at border)",["Road","Air","Sea","Rail"],transport,v=>{ transportTouchedRef.current = true; setTransport(v); setRouteNote(""); if (v==="Air" || v==="Sea") setRouteLegs([]); }],
                ["Port of Entry",["Beitbridge","Forbes (Mutare)","Chirundu","Plumtree","Victoria Falls","Harare Airport","Bulawayo Airport","Joshua Nkomo Airport"],portEntry,v=>{ portTouchedRef.current = true; setPortEntry(v); setRouteNote(""); }],
              ].map(([label,opts,val,set])=>(
                <div key={label}>
                  <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>{label}</label>
                  <select className="ls" value={val} onChange={e=>set(e.target.value)}>
                    {opts.map(o=><option key={o}>{o}</option>)}
                  </select>
                </div>
              ))}
              {routeSuggestion && (() => {
                const r = routeSuggestion;
                const path = r.gateway && r.legs.length > 1 ? `${r.legs[0]} → ${r.gateway} → ${r.legs.slice(1).join(" → ")}` : r.legs.join(" → ");
                const differs = (r.portOfEntry && r.portOfEntry !== portEntry) || (r.borderMode && r.borderMode !== transport);
                const apply = (mode) => {
                  if (r.portOfEntry) setPortEntry(r.portOfEntry);
                  if (mode) setTransport(mode);
                  setRouteLegs(r.legs || []); setRouteNote("Applied from the invoice route");
                };
                const btn = { background:"none", border:"1px solid #334155", borderRadius:6, color:"#93c5fd", cursor:"pointer", fontSize:10, padding:"3px 8px" };
                return (
                  <div style={{ border:"1px solid #1e3a5f", background:"#0b1a2e", borderRadius:8, padding:"8px 10px", fontSize:11, color:"#cbd5e1", lineHeight:1.5 }}>
                    <div style={{ fontSize:9, fontWeight:700, letterSpacing:".1em", textTransform:"uppercase", color:"#60a5fa", marginBottom:3 }}>
                      Route{r.legs.length > 1 ? " · multimodal" : ""}{r.corridor ? ` · ${r.corridor}` : ""}
                    </div>
                    <div style={{ fontWeight:600 }}>{path}</div>
                    {r.portOfEntry && <div>Usual port of entry: <b>{r.portOfEntry}</b> · mode at border: <b>{r.borderMode}</b>{r.altBorderMode ? ` (or ${r.altBorderMode})` : ""}</div>}
                    {!r.portOfEntry && r.borderMode === "Air" && <div>Air freight — choose the airport of entry.</div>}
                    {r.legs.length > 1 && routeLegs.includes("Sea") && <div style={{ color:"#94a3b8" }}>The BOE declares the mode at the border; freight and insurance defaults use the sea leg.</div>}
                    <div style={{ color:"#64748b", fontSize:10 }}>Read from the invoice — {r.reason}</div>
                    {routeNote && <div style={{ color: r.confidence === "high" ? "#22c55e" : "#f59e0b", fontSize:10, marginTop:2 }}>{r.confidence === "high" ? "✓ " : "⚠ "}{routeNote}</div>}
                    <div style={{ display:"flex", gap:6, marginTop:5, flexWrap:"wrap" }}>
                      {differs && <button type="button" style={btn} onClick={()=>apply(r.borderMode)}>Use {r.portOfEntry ? `${r.portOfEntry} / ` : ""}{r.borderMode}</button>}
                      {r.altBorderMode && transport !== r.altBorderMode && <button type="button" style={btn} onClick={()=>apply(r.altBorderMode)}>By {r.altBorderMode.toLowerCase()} instead</button>}
                    </div>
                  </div>
                );
              })()}
              <div>
                <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>Country of Origin</label>
                <select className="ls" value={origin} onChange={e=>setOrigin(e.target.value)}>
                  <option value="">— Select —</option>
                  {Object.keys(COUNTRY_CODES).map(c=><option key={c}>{c}</option>)}
                </select>
                {!origin && exporterCountry && (() => {
                  const name = Object.keys(COUNTRY_CODES).find(k => COUNTRY_CODES[k] === exporterCountry);
                  return name ? (
                    <div style={{ fontSize:10, color:"#f59e0b", marginTop:4, lineHeight:1.4 }}>
                      Exporter is in {name}. Origin is where the goods were made — often, not always, the exporter's country.{" "}
                      <button type="button" onClick={()=>setOrigin(name)} style={{ background:"none", border:"none", color:"#60a5fa", cursor:"pointer", fontSize:10, padding:0, textDecoration:"underline" }}>Use {name}</button>
                    </div>) : null;
                })()}
              </div>
              <div>
                <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>Importer / Consignee</label>
                <input className="ls" value={importerName} onChange={e=>setImporterName(e.target.value)} placeholder="Read from invoice"/>
              </div>
              <div>
                <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>Exporter / Supplier</label>
                <input className="ls" value={exporterName} onChange={e=>setExporterName(e.target.value)} placeholder="Read from invoice"/>
                {partiesNote && <div style={{ fontSize:10, color:"#22c55e", marginTop:4, lineHeight:1.4 }}>✓ {partiesNote}</div>}
              </div>
              <div>
                <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>Incoterm (on invoice)</label>
                <select className="ls" value={incoterm} onChange={e=>{ setIncoterm(e.target.value); setIncotermAuto(false); setIncotermNote(""); }}>
                  <option value="">— Read from invoice —</option>
                  {INCOTERMS.map(t=><option key={t}>{t}</option>)}
                </select>
                {incotermNote && <div style={{ fontSize:10, color:"#22c55e", marginTop:4, lineHeight:1.4 }}>✓ {incotermNote}</div>}
              </div>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
                <div>
                  <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>Invoice freight</label>
                  <input className="ls" type="number" min="0" step="0.01" value={freightInput} onChange={e=>setFreightInput(e.target.value)} placeholder="USD"/>
                </div>
                <div>
                  <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>{transport==="Air" ? "AWB freight" : "B/L / manifest freight"}</label>
                  <input className="ls" type="number" min="0" step="0.01" value={docFreightInput} onChange={e=>setDocFreightInput(e.target.value)} placeholder="USD"/>
                </div>
                <div>
                  <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>Insurance</label>
                  <input className="ls" type="number" min="0" step="0.01" value={insuranceInput} onChange={e=>setInsuranceInput(e.target.value)} placeholder="premium USD"/>
                </div>
                {PRE_BOARD_TERMS.includes(incoterm) && (
                  <div>
                    <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>Charges to on-board</label>
                    <input className="ls" type="number" min="0" step="0.01" value={chargesInput} onChange={e=>setChargesInput(e.target.value)} placeholder="packing, loading…"/>
                  </div>
                )}
                {DELIVERED_TERMS.includes(incoterm) && (
                  <div>
                    <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>Costs inside ZW</label>
                    <input className="ls" type="number" min="0" step="0.01" value={postImportInput} onChange={e=>setPostImportInput(e.target.value)} placeholder="after the border"/>
                  </div>
                )}
                {incoterm==="DDP" && (
                  <div>
                    <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>ZW duties in price</label>
                    <input className="ls" type="number" min="0" step="0.01" value={dutiesInPriceInput} onChange={e=>setDutiesInPriceInput(e.target.value)} placeholder="USD"/>
                  </div>
                )}
              </div>
              <div style={{ fontSize:10, color:"#64748b", lineHeight:1.5 }}>
                {transport==="Air"
                  ? "Air: the higher of invoice and AWB freight is used, but never more than 15% of FOB. No freight → 15% of FOB (covers insurance)."
                  : "Freight/insurance as given. Not given: 5% of FOB from SADC neighbours, 7.5% rest of Africa, 15% by sea or from overseas; insurance 1% (road, rail, sea, overseas)."}
              </div>
              <div>
                <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>Tax clearance (ITF 263)</label>
                <select className="ls" value={taxClearance} onChange={e=>setTaxClearance(e.target.value)}>
                  <option value="">— Not stated —</option>
                  <option value="yes">Valid ITF 263 held</option>
                  <option value="no">None — presumptive tax 20%</option>
                </select>
              </div>
              <div>
                <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>
                  RBZ Rate (ZWG/USD) <span style={{ fontWeight:400, textTransform:"none", letterSpacing:0, color:"#10B981" }}>· live</span>
                </label>
                <input className="ls" type="number" step="0.01" value={rbzRate} onChange={e=>setRbzRate(e.target.value)} placeholder="13.50"/>
              </div>
              <div>
                <label style={{ display:"block", fontSize:10, color:"#475569", letterSpacing:".07em", textTransform:"uppercase", marginBottom:5 }}>
                  Shipment file <span style={{ fontWeight:400, textTransform:"none", letterSpacing:0 }}>· optional</span>
                </label>
                <select className="ls" value={shipmentId} onChange={e=>setShipmentId(e.target.value)}>
                  <option value="">— Not linked —</option>
                  {shipmentId && !shipmentFiles.some(s => String(s.id) === String(shipmentId)) && <option value={shipmentId}>Shipment #{shipmentId}</option>}
                  {shipmentFiles.map(s => <option key={s.id} value={s.id}>{s.reference}{s.customer_name ? ` · ${s.customer_name}` : ""}</option>)}
                </select>
              </div>
            </div>
          </div>

          <hr className="hz"/>

          {/* Documents */}
          <div>
            <div style={{ fontSize:9, fontWeight:700, letterSpacing:".14em", textTransform:"uppercase", color:"#eab308", marginBottom:12 }}>Shipping Documents</div>
            <div className={`dz ${dragging?"drag":""}`} onClick={()=>fileRef.current.click()}
              onDrop={e=>{e.preventDefault();setDragging(false);handleFile(e.dataTransfer.files[0]);}}
              onDragOver={e=>{e.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)}>
              <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.csv,.xml,.xlsx,.xls,.jpg,.jpeg,.png,.tiff,.tif,.webp,image/*" style={{ display:"none" }} onChange={e=>handleFile(e.target.files[0])}/>
              <div style={{ fontSize:24, marginBottom:6 }}>📄</div>
              {fileName
                ? <div style={{ fontSize:12, color:"#eab308", fontWeight:500 }}>
                    {fileLoading ? <><span className="spin" style={{ width:10,height:10,border:"2px solid rgba(234,179,8,.3)",borderTop:"2px solid #eab308",borderRadius:"50%",display:"inline-block",marginRight:6 }}/>Reading…</> : `✓ ${fileName}`}
                  </div>
                : <>
                    <div style={{ fontSize:11.5, color:"#475569" }}>Drop invoice or packing list</div>
                    <div style={{ fontSize:10, color:"#eab308", marginTop:4 }}>PDF · DOCX · XLSX · CSV · JPG · PNG · TXT</div>
                  </>
              }
              {fileWarning && <div style={{ marginTop:8, fontSize:10, color:"#f59e0b", background:"rgba(245,158,11,.1)", borderRadius:6, padding:"6px 10px", textAlign:"left" }}>⚠ {fileWarning}</div>}
            </div>
            {docLanguage && !docLanguage.isEnglish && (
              <div style={{ marginTop:8, fontSize:11, color:"#93c5fd", background:"rgba(59,130,246,.1)", border:"1px solid rgba(59,130,246,.3)", borderRadius:8, padding:"8px 10px" }}>
                🌐 This invoice looks like <b>{docLanguage.name}</b>.
                <button className="lb lg2" style={{ width:"100%", justifyContent:"center", marginTop:6, fontSize:11 }} disabled={translating} onClick={translateDoc}>
                  {translating ? "Translating…" : "Translate to English"}
                </button>
                <div style={{ fontSize:9.5, color:"#64748b", marginTop:4 }}>The invoice text is sent to the AI translation service. Numbers are kept as written and checked afterwards.</div>
              </div>
            )}
            {originalText && (
              <div style={{ marginTop:8, fontSize:11, color:"#86efac", background:"rgba(34,197,94,.08)", border:"1px solid rgba(34,197,94,.25)", borderRadius:8, padding:"8px 10px", display:"flex", alignItems:"center", gap:8 }}>
                <span style={{ flex:1 }}>🌐 Translated from {translatedFrom}</span>
                <button className="lb lg2" style={{ fontSize:10, padding:"4px 8px" }} onClick={()=>{ setDocText(originalText); setOriginalText(""); setTranslatedFrom(""); }}>Restore original</button>
              </div>
            )}
            <div style={{ fontSize:10, color:"#334155", margin:"8px 0 6px", textAlign:"center" }}>— or paste text —</div>
            <textarea className="tdoc" value={docText} onChange={e=>setDocText(e.target.value)} placeholder="Paste invoice / packing list text…"/>
            <div style={{ display:"flex", gap:7, marginTop:8 }}>
              <button className="lb lg2" style={{ flex:1, fontSize:11 }} onClick={()=>setDocText("")}>Clear</button>
            </div>
          </div>

          <hr className="hz"/>

          {onNavigate && (
            <button className="lb lg2" style={{ width:"100%", justifyContent:"center", padding:"10px", marginBottom:4 }}
              onClick={()=>onNavigate("zimra")}>Go to Zimra BOE Viewer →</button>
          )}

          <button className="lb lp" style={{ width:"100%", justifyContent:"center", padding:"13px" }}
            onClick={()=>run()} disabled={loading||!docText.trim()}>
            {loading
              ? <><span className="spin" style={{ width:14,height:14,border:"2px solid rgba(10,15,30,.3)",borderTop:"2px solid #0a0f1e",borderRadius:"50%",display:"inline-block" }}/> Processing…</>
              : <><span style={{ fontSize:16 }}>⚡</span> Generate BOE Analysis</>
            }
          </button>

          {/* KB stats */}
          <div style={{ background:"#0d1525", border:"1px solid #1e2d47", borderRadius:10, padding:"12px 14px" }}>
            <div style={{ fontSize:10, color:"#eab308", fontWeight:700, marginBottom:6, letterSpacing:".08em" }}>KNOWLEDGE BASE</div>
            <div style={{ fontSize:11, color:"#64748b", lineHeight:1.7 }}>
              <div>📘 Duty from the SI 203/2022 tariff (with SI 162/2024, SI 195/2026)</div>
              <div>🛂 Licences, prohibitions from SI 59/2026</div>
              <div>⚠ Lines needing a check are flagged, not guessed</div>
              <div>📏 Auto-chunking for large invoices</div>
            </div>
          </div>
        </aside>

        {/* Main panel */}
        <main style={{ padding:"20px 24px", overflowY:"auto", display:"flex", flexDirection:"column", gap:16 }}>
          <div style={{ display:"flex", gap:6, flexWrap:"wrap", alignItems:"center" }}>
            <button className="lb lg2 mob-params-btn" onClick={()=>setMobParams(true)} style={{ fontSize:11, padding:"8px 13px", borderRadius:8 }}>⚙ Parameters</button>
            <button className={`tab ${view==="input"?"on":""}`} onClick={()=>setView("input")}>Input</button>
            {reviewData && (
              <button className={`tab ${view==="review"?"on":""}`} onClick={()=>setView("review")} style={{ borderColor: view==="review" ? "#60a5fa" : undefined, color: view==="review" ? "#60a5fa" : undefined }}>
                Review ({reviewData.rows?.length || 0} rows)
              </button>
            )}
            <button className={`tab ${view==="results"?"on":""}`} onClick={()=>setView("results")} disabled={!result&&!loading}>
              {loading ? "Processing…" : result ? `BOE Results (${result.line_items?.length||0} items)` : "BOE Results"}
            </button>
            {result && (
              <div style={{ marginLeft:"auto", display:"flex", alignItems:"center", gap:6, fontSize:12 }}>
                <span className="dot" style={{ background:readyColor, boxShadow:`0 0 6px ${readyColor}` }}/>
                <span style={{ color:readyColor }}>{result.ready_to_register?"Ready to register":"Action required"}</span>
              </div>
            )}
          </div>

          {/* Welcome */}
          {view==="input" && !loading && (
            <div className="fadeup" style={{ textAlign:"center", padding:"48px 20px" }}>
              <div style={{ width:64, height:64, borderRadius:18, background:"linear-gradient(135deg,#eab308,#ca8a04)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:28, margin:"0 auto 20px", boxShadow:"0 0 32px rgba(234,179,8,.25)" }}>⚖</div>
              <h1 style={{ fontSize:22, fontWeight:700, color:"#f8fafc", marginBottom:8 }}>Lunarae BOE Intelligence</h1>
              <p style={{ fontSize:14, color:"#64748b", maxWidth:480, margin:"0 auto 28px", lineHeight:1.8 }}>
                Upload your invoice. Lunarae's Zimbabwe HS knowledge base auto-applies CBCA flags, import licence requirements, duty rates and VAT — then generates a ZIMRA-ready Bill of Entry with ASYCUDA XML.
              </p>
              <div className="g3" style={{ maxWidth:520, margin:"0 auto" }}>
                {[
                  ["📦","549+ HS Codes","Pre-trained with EDA HOME invoice data + Zimbabwe Tariff Book"],
                  ["🔒","CBCA Smart Flags","Automatically applies SI 35/2024 CBCA to all applicable items"],
                  ["⚡","Auto-Chunking","Splits 500+ item invoices into batches to avoid token limits"],
                ].map(([icon,title,desc])=>(
                  <div key={title} className="lsm">
                    <div style={{ fontSize:22, marginBottom:8 }}>{icon}</div>
                    <div style={{ fontSize:12, fontWeight:600, color:"#e2e8f0", marginBottom:4 }}>{title}</div>
                    <div style={{ fontSize:11, color:"#475569", lineHeight:1.5 }}>{desc}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Invoice Review Grid */}
          {view==="review" && reviewData && !loading && (
            <div className="fadeup">
              {ingestData && (() => {
                const repairs = (ingestData.rows || reviewData?.rows || []).filter(r => r.repairSuggestions?.length).length;
                const score = ingestData.readiness?.score;
                return (
                  <details style={{ marginBottom:12, border:"1px solid #1e2d47", borderRadius:10, background:"#0a0f1e" }}>
                    <summary style={{ cursor:"pointer", padding:"9px 14px", fontSize:12, color:"#94a3b8", display:"flex", gap:14, alignItems:"center", flexWrap:"wrap", listStyle:"none" }}>
                      <span style={{ fontWeight:700, color:"#cbd5e1" }}>▸ Document insights</span>
                      {score != null && <span>Readiness <b style={{ color: score >= 80 ? "#22c55e" : score >= 60 ? "#f59e0b" : "#ef4444" }}>{score}/100</b></span>}
                      {repairs > 0 && <span style={{ color:"#f59e0b" }}>{repairs} repair suggestion{repairs > 1 ? "s" : ""}</span>}
                      <span style={{ marginLeft:"auto", fontSize:10, color:"#475569" }}>readiness · history · repairs{(user?.role === 'admin' || user?.role === 'super_admin') ? " · debug" : ""}</span>
                    </summary>
                    <div style={{ padding:"4px 12px 12px" }}>
              {ingestData?.readiness && (
                <ReadinessScore readiness={ingestData.readiness} />
              )}
              {ingestData?.uploadId && (
                <DocumentTimeline uploadId={ingestData.uploadId} />
              )}
              {ingestData && (ingestData.rows || reviewData?.rows || []).some(r => r.repairSuggestions?.length) && (
                <RepairSuggestions
                  rows={ingestData.rows || reviewData.rows}
                  uploadId={ingestData.uploadId}
                  supplierName={reviewData?.supplier}
                  onRepaired={rows => setReviewData(prev => ({ ...prev, rows }))}
                />
              )}
              {(user?.role === 'admin' || user?.role === 'super_admin') && ingestData && (
                <DebugPanel
                  extraction={ingestData.extractionResult}
                  layoutInfo={ingestData.layoutInfo}
                  parseResult={ingestData.parseResult}
                  validationSummary={ingestData.validationSummary}
                  docType={ingestData.docType}
                  readiness={ingestData.readiness}
                  rows={ingestData.rows}
                  processingMs={ingestData.processingMs}
                />
              )}
                    </div>
                  </details>
                );
              })()}
              <InvoiceReviewGrid
                parseResult={reviewData}
                filename={reviewData.filename}
                onConfirm={(rows) => {
                  setConfirmedRows(rows);
                  run(rows);
                }}
                onBack={() => setView("input")}
              />
            </div>
          )}

          {/* Loading */}
          {loading && (
            <div style={{ display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", padding:"60px 20px" }}>
              <div style={{ position:"relative", width:56, height:56, marginBottom:24 }}>
                <div className="spin" style={{ position:"absolute", inset:0, border:"3px solid #1e2d47", borderTop:"3px solid #eab308", borderRadius:"50%" }}/>
                <div style={{ position:"absolute", inset:8, borderRadius:"50%", background:"linear-gradient(135deg,#eab308,#ca8a04)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:18 }}>⚖</div>
              </div>
              <div style={{ fontSize:16, fontWeight:600, color:"#f8fafc", marginBottom:6 }}>Processing your documents</div>
              <div className="pulse" style={{ fontSize:12, color:"#64748b", marginBottom:8 }}>{stages[stageIdx]}</div>
              <ProcessingProgress progress={progress} queuedJob={queuedJob} />
              <div style={{ display:"flex", gap:5 }}>
                {stages.map((_,i)=>(
                  <div key={i} style={{ width:i<=stageIdx?20:6, height:6, borderRadius:3, background:i<=stageIdx?"#eab308":"#1e2d47", transition:"all .3s" }}/>
                ))}
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <div style={{ background:"#1a0808", border:"1px solid #7f1d1d", borderRadius:12, padding:"14px 18px", color:"#fca5a5", fontSize:13 }}>
              ⚠ {error}
              <div style={{ fontSize:11, color:"#ef4444", marginTop:6 }}>
                Tip: Large invoices (50+ items) use the hybrid classification engine automatically. Invoices over 1000 items are queued for background processing. Ensure each line follows the format: "# Description [HS] QTY VALUE".
              </div>
            </div>
          )}

          {/* Results */}
          {result && view==="results" && !loading && (
            <div className="fadeup" style={{ display:"flex", flexDirection:"column", gap:16 }}>

              {ingestData?.uploadId && (
                <DocumentTimeline uploadId={ingestData.uploadId} />
              )}

              {/* Summary header */}
              <div className="lcard">
                <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:16, flexWrap:"wrap" }}>
                  <div style={{ fontSize:13, fontWeight:600, color:"#eab308" }}>Bill of Entry — {result.entry_type}</div>
                  <div style={{ marginLeft:"auto", display:"flex", gap:8, flexWrap:"wrap" }}>
                    <button
                      onClick={() => { setWsForm({ importer: result.importer || '', exporter: result.exporter || '', invoice_number: '', transport_mode: transport.toLowerCase() }); setShowWsModal(true); }}
                      disabled={!result?.line_items?.length}
                      style={{ background:'linear-gradient(135deg,#10B981,#059669)', border:'none', borderRadius:10, padding:'6px 12px', fontSize:11, fontWeight:700, color:'#fff', cursor:'pointer', display:'inline-flex', alignItems:'center', gap:6, opacity:result?.line_items?.length?1:0.5 }}
                    >
                      💾 Save as Worksheet
                    </button>
                    <button className="lb lx" onClick={()=>{setXmlLoading(true);try{downloadXml(result,rbzRate,{consolidate:combineLines})}finally{setXmlLoading(false)}}} disabled={xmlLoading} style={{ fontSize:11, padding:"6px 12px" }}>
                      {xmlLoading?"…":"↓"} ASYCUDA XML
                    </button>
                  </div>
                </div>

                {/* Worksheet saved success banner */}
                {wsSuccess && (
                  <div style={{ marginBottom:12, padding:'10px 14px', background:'rgba(16,185,129,0.08)', border:'1px solid rgba(16,185,129,0.25)', borderRadius:10, fontSize:12, color:'#10B981', display:'flex', alignItems:'center', gap:10 }}>
                    ✓ Worksheet #{wsSuccess.worksheet_id} saved successfully.
                    <span style={{ color:'#94a3b8', fontSize:11 }}>Go to Worksheets to export as Excel.</span>
                  </div>
                )}
                <div className="g4">
                  {[["Importer",result.importer],["Exporter",result.exporter],["Origin",result.country_of_origin],["Port",result.port_of_entry]].map(([k,v])=>(
                    <div key={k}>
                      <div style={{ fontSize:9, color:"#475569", textTransform:"uppercase", letterSpacing:".1em", marginBottom:3 }}>{k}</div>
                      <div style={{ fontSize:12, fontWeight:500, color:"#e2e8f0" }}>{v||"—"}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Compliance alerts */}
              {result.compliance_alerts?.length > 0 && (
                <div className="lcard">
                  <div style={{ fontSize:13, fontWeight:600, color:"#f8fafc", marginBottom:12, display:"flex", alignItems:"center", gap:8 }}>
                    🚨 Compliance Alerts
                    <span style={{ background:"#7f1d1d", color:"#fca5a5", fontSize:11, borderRadius:20, padding:"1px 8px" }}>{result.compliance_alerts.length}</span>
                  </div>
                  {result.compliance_alerts.map((a,i)=>{
                    const ac = ALERT_MAP[a.severity]||ALERT_MAP.INFO;
                    return (
                      <div key={i} style={{ background:ac.bg, border:`1px solid ${ac.border}`, borderLeft:`4px solid ${ac.color}`, borderRadius:10, padding:"12px 14px", marginBottom:8 }}>
                        <div style={{ display:"flex", gap:8 }}>
                          <span style={{ fontSize:14 }}>{ac.icon}</span>
                          <div style={{ flex:1 }}>
                            <div style={{ fontWeight:600, fontSize:12, color:ac.color, marginBottom:3 }}>{a.item}</div>
                            <div style={{ fontSize:11.5, color:"#374151", marginBottom:5 }}>{a.alert}</div>
                            <div style={{ fontSize:11, fontWeight:600, color:ac.color }}>→ {a.action_required}</div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* CBCA/Licence summary */}
              {result.line_items?.length > 0 && (() => {
                const cbca = result.line_items.filter(i=>i.cbca_required||i.compliance_status?.includes("CBCA")).length;
                const lic  = result.line_items.filter(i=>i.import_licence_required||i.compliance_status?.includes("LICENCE")).length;
                const clear = result.line_items.filter(i=>i.compliance_status==="CLEAR").length;
                return (
                  <div className="g3">
                    {[[cbca,"CBCA Required","#a16207","#fef9c3"],
                      [lic,"Licence Required","#c2410c","#fff7ed"],
                      [clear,"Clear","#15803d","#dcfce7"]].map(([cnt,lbl,col,bg])=>(
                      <div key={lbl} style={{ background:bg, border:`1px solid ${col}20`, borderRadius:12, padding:"16px", textAlign:"center" }}>
                        <div style={{ fontSize:24, fontWeight:700, color:col }}>{cnt}</div>
                        <div style={{ fontSize:10, color:col, textTransform:"uppercase", letterSpacing:".08em", marginTop:4 }}>{lbl}</div>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {/* Duty summary */}
              {result.totals && (
                <div className="lcard">
                  <div style={{ fontSize:13, fontWeight:600, color:"#f8fafc", marginBottom:14 }}>💰 Duty Summary</div>
                  <div className="g3">
                    {[["Total CIF",fmtUSD(result.totals.total_cif_usd)],
                      ["Customs Duty",fmtUSD(result.totals.total_customs_duty_usd)],
                      ["VAT 15.5%",fmtUSD(result.totals.total_vat_usd)],
                      ...[["Excise",result.totals.total_excise_usd],["Surtax",result.totals.total_surtax_usd],
                          ["Vehicle Surcharge",result.totals.total_vehicle_surcharge_usd],["Presumptive Tax",result.totals.total_presumptive_tax_usd]]
                        .filter(([,v])=>Number(v)>0).map(([l,v])=>[l,fmtUSD(v)])].map(([l,v])=>(
                      <div key={l} className="stat">
                        <div style={{ fontSize:18, fontWeight:700, color:"#eab308", marginBottom:4 }}>{v}</div>
                        <div style={{ fontSize:10, color:"#475569", textTransform:"uppercase", letterSpacing:".1em" }}>{l}</div>
                      </div>
                    ))}
                  </div>
                  {result.valuation && (
                    <div style={{ marginTop:10, fontSize:11, color:"#94a3b8", lineHeight:1.7 }}>
                      Customs value ({result.valuation.incoterm}{result.valuation.mode ? ` · ${result.valuation.mode}` : ""}):
                      {" "}FOB {fmtUSD(result.valuation.fob)} + freight {fmtUSD(result.valuation.freight)} <span style={{ color:"#64748b" }}>({result.valuation.sources?.freight})</span>
                      {" "}+ insurance {fmtUSD(result.valuation.insurance)} <span style={{ color:"#64748b" }}>({result.valuation.sources?.insurance})</span>
                      {" "}= VDP {fmtUSD(result.valuation.vdp)}
                      {Number(result.totals.total_duty_forex_usd) > 0 && <div>Duty payable in foreign currency: {fmtUSD(result.totals.total_duty_forex_usd)}</div>}
                    </div>
                  )}
                  <div style={{ marginTop:12, padding:"14px 16px", background:"#080d18", borderRadius:10, border:"1px solid #1e2d47", display:"flex", justifyContent:"space-between", flexWrap:"wrap", gap:8 }}>
                    <div>
                      <div style={{ fontSize:11, color:"#475569", marginBottom:3 }}>Total Duty Payable</div>
                      <div style={{ fontSize:22, fontWeight:700, color:"#eab308" }}>{fmtUSD(result.totals.total_duty_payable_usd)}</div>
                    </div>
                    <div style={{ textAlign:"right" }}>
                      <div style={{ fontSize:11, color:"#475569", marginBottom:3 }}>ZWG @ {rbzRate}</div>
                      <div style={{ fontSize:18, fontWeight:600, color:"#94a3b8" }}>
                        ZWG {Number(result.totals.total_duty_payable_zwg||0).toLocaleString("en",{maximumFractionDigits:2})}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Line items table */}
              {result.line_items?.length > 0 && (
                <div className="lcard" style={{ padding:0, overflow:"hidden" }}>
                  <div style={{ padding:"16px 20px 12px", borderBottom:"1px solid #1e2d47", display:"flex", alignItems:"center", gap:8 }}>
                    <span style={{ fontSize:13, fontWeight:600, color:"#f8fafc" }}>📦 Line Items</span>
                    <span style={{ background:"#0f1729", color:"#64748b", border:"1px solid #1e2d47", borderRadius:20, padding:"1px 8px", fontSize:11 }}>{result.line_items.length}</span>
                    <span style={{ fontSize:10, color:"#334155", marginLeft:4 }}>enriched with Zimbabwe HS knowledge base</span>
                  </div>
                  <div style={{ overflowX:"auto" }}>
                    <table style={{ width:"100%", borderCollapse:"collapse", fontSize:11 }}>
                      <thead>
                        <tr style={{ background:"#080d18" }}>
                          {["#","Description","HS Code","Qty","CIF","Duty%","Duty","VAT","Total","CBCA","Lic","Status","Conf","Review"].map(h=>(
                            <th key={h} style={{ textAlign:"left", padding:"10px 10px", color:"#475569", fontSize:9, fontWeight:600, letterSpacing:".1em", textTransform:"uppercase", borderBottom:"1px solid #1e2d47", whiteSpace:"nowrap" }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {result.line_items.map((item,i)=>{
                          const st = STATUS_MAP[item.compliance_status]||STATUS_MAP.CLEAR;
                          return (
                            <tr key={i} className="irow" style={{ background:i%2===0?"rgba(13,21,37,.8)":"transparent", borderBottom:"1px solid #0f1729" }}>
                              <td style={{ padding:"8px 10px", color:"#64748b", fontFamily:"monospace", fontSize:10 }}>{item.line_no}</td>
                              <td style={{ padding:"8px 10px", maxWidth:180 }}>
                                <div style={{ fontWeight:500, color:"#e2e8f0", fontSize:11 }}>{item.description}</div>
                                {item.permit_notes && <div style={{ fontSize:9, color:"#f59e0b", marginTop:2 }}>⚠ {item.permit_notes}</div>}
                                {[...(item.duty_warnings||[]), ...(item.control_warnings||[])].map((w,wi)=>(
                                  <div key={wi} style={{ fontSize:9, color: /PROHIBITED|NOT CLASSIFIED/.test(w) ? "#f87171" : "#f59e0b", marginTop:2 }}>⚠ {w}</div>
                                ))}
                                {(item.possible_suspensions||[]).map((x,xi)=>(
                                  <div key={"s"+xi} style={{ fontSize:9, color:"#60a5fa", marginTop:2 }}>ℹ Possible suspension {x.id} ({x.basis}){x.effective_rate_pct!=null?` at ${x.effective_rate_pct}%`:""} — not applied</div>
                                ))}
                              </td>
                              <td style={{ padding:"8px 10px", fontFamily:"monospace", color:"#94a3b8", fontSize:10, whiteSpace:"nowrap" }}>{item.hs_code}</td>
                              <td style={{ padding:"8px 10px", color:"#94a3b8", whiteSpace:"nowrap", fontSize:10 }}>{item.quantity}</td>
                              <td style={{ padding:"8px 10px", color:"#cbd5e1", whiteSpace:"nowrap", fontSize:10 }}>{fmtUSD(item.cif_value_usd)}</td>
                              <td style={{ padding:"8px 10px", color:"#94a3b8", textAlign:"center", fontSize:10 }}>{fmtPct(item.duty_rate)}</td>
                              <td style={{ padding:"8px 10px", color:"#cbd5e1", whiteSpace:"nowrap", fontSize:10 }}>{fmtUSD(item.customs_duty_usd)}</td>
                              <td style={{ padding:"8px 10px", color:"#cbd5e1", whiteSpace:"nowrap", fontSize:10 }}>{fmtUSD(item.vat_usd)}</td>
                              <td style={{ padding:"8px 10px", fontWeight:600, color:"#eab308", whiteSpace:"nowrap", fontSize:10 }}>{fmtUSD(item.total_duty_usd)}</td>
                              <td style={{ padding:"8px 10px", textAlign:"center" }}>
                                {(item.cbca_required||item.compliance_status?.includes("CBCA"))
                                  ? <span style={{ color:"#a16207", fontSize:14 }}>✓</span>
                                  : <span style={{ color:"#334155", fontSize:11 }}>—</span>}
                              </td>
                              <td style={{ padding:"8px 10px", textAlign:"center" }}>
                                {item.import_licence_required
                                  ? <span style={{ color:"#c2410c", fontSize:14 }}>✓</span>
                                  : <span style={{ color:"#334155", fontSize:11 }}>—</span>}
                              </td>
                              <td style={{ padding:"8px 10px" }}>
                                <span style={{ background:st.bg, color:st.color, fontSize:9, fontWeight:600, borderRadius:20, padding:"2px 7px", display:"inline-flex", alignItems:"center", gap:3, whiteSpace:"nowrap" }}>
                                  <span className="dot" style={{ width:4, height:4, background:st.dot }}/>
                                  {item.compliance_status}
                                </span>
                              </td>
                              <td style={{ padding:"8px 10px", whiteSpace:"nowrap" }}>
                                {(() => {
                                  const conf = item.confidence;
                                  if (conf == null) return <span style={{ fontSize:9, color: item._hs_approved ? "#10B981" : "#64748b" }}>{item._hs_approved ? "Approved" : "—"}</span>;
                                  const cc = conf >= 95 ? "#10B981" : conf >= 80 ? "#F59E0B" : "#EF4444";
                                  return (
                                    <span style={{ display:"inline-flex", alignItems:"center", gap:3, padding:"2px 8px", borderRadius:20, fontSize:9, fontWeight:700, background:cc+"18", color:cc, border:`1px solid ${cc}35` }}>
                                      <span style={{ width:4, height:4, borderRadius:"50%", background:cc, flexShrink:0 }} />
                                      {conf}%
                                    </span>
                                  );
                                })()}
                              </td>
                              <td style={{ padding:"8px 10px" }}>
                                <button
                                  onClick={() => setReviewItem({ item, index: i })}
                                  style={{ background:"rgba(96,165,250,0.1)", border:"1px solid rgba(96,165,250,0.3)", borderRadius:6, padding:"3px 8px", fontSize:9, fontWeight:600, color:"#60a5fa", cursor:"pointer", whiteSpace:"nowrap" }}
                                  onMouseEnter={e=>{ e.currentTarget.style.background="rgba(96,165,250,0.2)"; e.currentTarget.style.borderColor="rgba(96,165,250,0.5)" }}
                                  onMouseLeave={e=>{ e.currentTarget.style.background="rgba(96,165,250,0.1)"; e.currentTarget.style.borderColor="rgba(96,165,250,0.3)" }}
                                >
                                  Review
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Notes */}
              {result.boe_notes && (
                <div className="lcard" style={{ borderColor:"rgba(234,179,8,.2)" }}>
                  <div style={{ fontSize:12, fontWeight:600, color:"#eab308", marginBottom:8 }}>📝 Notes</div>
                  <div style={{ fontSize:12, color:"#94a3b8", lineHeight:1.8 }}>{result.boe_notes}</div>
                </div>
              )}

              {/* Export */}
              <div className="lcard" style={{ textAlign:"center", padding:24 }}>
                <div style={{ fontSize:13, fontWeight:600, color:"#f8fafc", marginBottom:6 }}>Export Documents</div>
                <div style={{ fontSize:12, color:"#475569", marginBottom:18 }}>Download your completed BOE for ZIMRA submission</div>
                <div style={{ textAlign:"left", maxWidth:520, margin:"0 auto 18px", padding:"12px 14px", border:"1px solid #1e293b", borderRadius:10 }}>
                  <ConsolidationPanel dark lines={result.line_items || []} origin={COUNTRY_CODES[result.country_of_origin] || ""} combine={combineLines} onToggle={on => { setCombineLines(on); setConsolidatePreference(on); }} />
                </div>
                <button className="lb lx" onClick={()=>{setXmlLoading(true);try{downloadXml(result,rbzRate,{consolidate:combineLines})}finally{setXmlLoading(false)}}} disabled={xmlLoading} style={{ minWidth:200 }}>
                  {xmlLoading ? <span className="spin" style={{ width:14,height:14,border:"2px solid rgba(255,255,255,.3)",borderTop:"2px solid #fff",borderRadius:"50%",display:"inline-block" }}/> : "📂"}
                  Download ASYCUDA XML
                </button>
                <div style={{ marginTop:12, fontSize:10, color:"#334155" }}>
                  XML formatted for ZIMRA ASYCUDA World · {result.line_items?.length||0} invoice lines{combineLines ? ` → ${consolidateLines(result.line_items || [], { origin: COUNTRY_CODES[result.country_of_origin] || "" }).items.length} ASYCUDA items` : ""} · SI 203/2022 tariff
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>

    {reviewItem && (
      <ClassificationReviewModal
        item={reviewItem.item}
        userFullName={user?.full_name || ""}
        onClose={() => setReviewItem(null)}
        onApproved={(approvedHs) => handleClassificationApproved(reviewItem.index, approvedHs)}
      />
    )}

    {/* ── Save as Worksheet form modal ──────────────────────────── */}
    {showWsModal && (
      <div
        style={{ position:'fixed', inset:0, zIndex:9100, background:'rgba(15,23,42,0.45)', display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}
        onClick={() => setShowWsModal(false)}
      >
        <div
          style={{ background:'#1e293b', border:'1px solid rgba(255,255,255,0.08)', borderRadius:20, padding:28, width:'100%', maxWidth:480, boxShadow:'0 24px 64px rgba(0,0,0,0.4)' }}
          onClick={e => e.stopPropagation()}
        >
          <div style={{ fontSize:15, fontWeight:800, color:'#f1f5f9', marginBottom:4 }}>Save as Worksheet</div>
          <div style={{ fontSize:12, color:'#64748b', marginBottom:22 }}>Shipment details are optional — defaults are pulled from the invoice.</div>

          {[
            { key:'importer',       label:'Importer / Consignee', placeholder:'e.g. Acme Ltd' },
            { key:'exporter',       label:'Exporter / Shipper',   placeholder:'e.g. Shenzhen Co.' },
            { key:'invoice_number', label:'Invoice Number',       placeholder:'e.g. INV-2025-001' },
            { key:'transport_mode', label:'Transport Mode',        placeholder:'e.g. air, sea, road' },
          ].map(({ key, label, placeholder }) => (
            <div key={key} style={{ marginBottom:14 }}>
              <div style={{ fontSize:11, color:'#94a3b8', marginBottom:5, fontWeight:600, textTransform:'uppercase', letterSpacing:'0.06em' }}>{label}</div>
              <input
                value={wsForm[key]}
                onChange={e => setWsForm(f => ({ ...f, [key]: e.target.value }))}
                placeholder={placeholder}
                style={{ width:'100%', background:'rgba(255,255,255,0.06)', border:'1px solid rgba(255,255,255,0.1)', borderRadius:10, padding:'9px 13px', fontSize:13, color:'#f1f5f9', outline:'none', boxSizing:'border-box', fontFamily:'inherit' }}
              />
            </div>
          ))}

          <div style={{ display:'flex', justifyContent:'flex-end', gap:10, marginTop:24 }}>
            <button
              onClick={() => setShowWsModal(false)}
              style={{ background:'none', border:'1px solid rgba(255,255,255,0.12)', borderRadius:10, padding:'9px 18px', fontSize:13, color:'#94a3b8', cursor:'pointer' }}
            >
              Cancel
            </button>
            <button
              onClick={saveAsWorksheet}
              disabled={wsSaving}
              style={{ background:'linear-gradient(135deg,#10B981,#059669)', border:'none', borderRadius:10, padding:'9px 20px', fontSize:13, fontWeight:700, color:'#fff', cursor:'pointer', opacity:wsSaving ? 0.6 : 1, display:'inline-flex', alignItems:'center', gap:6 }}
            >
              {wsSaving ? '⟳ Saving…' : '💾 Save Worksheet'}
            </button>
          </div>
        </div>
      </div>
    )}
    {incotermPrompt && (
      <div style={{ position:"fixed", inset:0, background:"rgba(2,6,23,.72)", zIndex:1000, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
        <div style={{ background:"#0d1525", border:"1px solid #1e2d47", borderRadius:12, padding:20, maxWidth:420, width:"100%" }}>
          <div style={{ fontSize:14, fontWeight:700, color:"#e2e8f0", marginBottom:6 }}>Which Incoterm is on this invoice?</div>
          <div style={{ fontSize:12, color:"#94a3b8", lineHeight:1.6, marginBottom:12 }}>
            {incotermPrompt.ambiguous
              ? `The invoice mentions more than one term (${incotermPrompt.candidates.join(", ")}). Choose the one the goods were sold on.`
              : "No Incoterm was found on the invoice. Choose the term the goods were sold on — it decides how the invoice value is converted to the customs value."}
          </div>
          <select className="ls" value={incotermPick} onChange={e=>setIncotermPick(e.target.value)} style={{ marginBottom:14 }}>
            <option value="">— Select —</option>
            {INCOTERMS.map(t=><option key={t}>{t}</option>)}
          </select>
          <div style={{ display:"flex", gap:8 }}>
            <button className="lb lg2" style={{ flex:1, justifyContent:"center" }} onClick={()=>setIncotermPrompt(null)}>Cancel</button>
            <button className="lb lp" style={{ flex:1, justifyContent:"center" }} disabled={!incotermPick}
              onClick={()=>{ const p = incotermPrompt; setIncotermPrompt(null); setIncoterm(incotermPick); setIncotermAuto(false); setIncotermNote(""); run(p.rows, incotermPick); }}>
              Continue
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
