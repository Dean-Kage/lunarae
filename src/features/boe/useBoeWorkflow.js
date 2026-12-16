/* BOE workflow hook
   COPIED VERBATIM from src/pages/LunaraeBOE.jsx (sha256 7d44ea20ddb0…) by a generator so the new
   BOE workspace (/boe/workspace) runs exactly the same calculation and API flow as /boe.
   LunaraeBOE.jsx is protected and was not modified. Do not change the logic here without
   changing it there too — or, once the workspace replaces /boe, delete the copy in LunaraeBOE. */
import { useState, useRef, useCallback, useEffect } from "react";
import { useAuth } from "../../context/AuthContext.jsx";
import {
  normaliseHS, MAX_BATCH, chunkLines, normalizeRows, safeJsonParse, fetchWithRetry, INCOTERMS, PRE_BOARD_TERMS, DELIVERED_TERMS, unclassifiedLine, DEFAULT_TAX_CODES, TAX_FIELDS, summariseBoe, COUNTRY_CODES, generateASYCUDAXml, downloadXml, STATUS_MAP, ALERT_MAP, fmtUSD, fmtPct, stages,
} from "./boeLogic.js";

export function useBoeWorkflow() {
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


  return {
    docText, setDocText, fileName, setFileName, entryType, setEntryType, transport, setTransport, rbzRate, setRbzRate, portEntry, setPortEntry, incoterm, setIncoterm, incotermAuto, setIncotermAuto, incotermNote, setIncotermNote, incotermPrompt, setIncotermPrompt, incotermPick, setIncotermPick, docLanguage, setDocLanguage, originalText, setOriginalText, translatedFrom, setTranslatedFrom, translating, setTranslating, freightInput, setFreightInput, docFreightInput, setDocFreightInput, insuranceInput, setInsuranceInput, chargesInput, setChargesInput, postImportInput, setPostImportInput, dutiesInPriceInput, setDutiesInPriceInput, taxClearance, setTaxClearance, origin, setOrigin, importerName, setImporterName, exporterName, setExporterName, exporterCountry, setExporterCountry, partiesNote, setPartiesNote, routeSuggestion, setRouteSuggestion, routeLegs, setRouteLegs, routeNote, setRouteNote, shipmentId, setShipmentId, shipmentFiles, setShipmentFiles, loading, setLoading, stageIdx, setStageIdx, result, setResult, error, setError, pdfLoading, setPdfLoading, xmlLoading, setXmlLoading, reviewItem, setReviewItem, dragging, setDragging, showWsModal, setShowWsModal, wsForm, setWsForm, wsSaving, setWsSaving, wsSuccess, setWsSuccess, view, setView, fileLoading, setFileLoading, fileWarning, setFileWarning, progress, setProgress, queuedJob, setQueuedJob, mobParams, setMobParams, reviewData, setReviewData, confirmedRows, setConfirmedRows, ingestData, setIngestData, taxCodesRef, portTouchedRef, transportTouchedRef, shipmentIdRef, fileRef, timerRef, translateDoc, readHeader, incotermRef, incotermAutoRef, handleFile, run, saveBoeAsync, handleClassificationApproved, saveAsWorksheet, user,
  };
}
