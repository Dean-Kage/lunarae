/* BOE Intelligence workspace — preview page at /boe/workspace, alongside the classic /boe.
   Same workflow and API calls as LunaraeBOE.jsx (via useBoeWorkflow, a verbatim copy of its logic);
   only the layout is new. Every figure shown comes from the server's engine or from the documents —
   this page never calculates a rate, tax, confidence or compliance result itself. */
import { useEffect, useMemo, useState, useCallback } from "react";
import "../features/boe/workspace.css";
import { useBoeWorkflow } from "../features/boe/useBoeWorkflow.js";
import {
  INCOTERMS, PRE_BOARD_TERMS, DELIVERED_TERMS, COUNTRY_CODES, downloadXml, fmtUSD, stages,
} from "../features/boe/boeLogic.js";
import ResultsTable, { LineDrawer, needsAttention } from "../features/boe/ResultsTable.jsx";
import ConsolidationPanel from "../features/boe/ConsolidationPanel.jsx";
import { consolidatePreference, setConsolidatePreference } from "../features/boe/consolidate.js";
import ClassificationReviewModal from "../components/review/ClassificationReviewModal.jsx";
import InvoiceReviewGrid from "../components/invoice/InvoiceReviewGrid.jsx";
import ReadinessScore from "../components/invoice/ReadinessScore.jsx";
import RepairSuggestions from "../components/invoice/RepairSuggestions.jsx";
import DebugPanel from "../components/invoice/DebugPanel.jsx";
import DocumentTimeline from "../components/invoice/DocumentTimeline.jsx";

const STEPS = [
  ["docs", "Documents"], ["ship", "Shipment Details"], ["class", "Classification"],
  ["review", "Review & Compliance"], ["gen", "BOE Generation"],
];
const ENTRY_TYPES = ["Home Consumption", "Transit", "Warehousing", "Temporary Import", "Export"];
const MODES = ["Road", "Air", "Sea", "Rail"];
const PORTS = ["Beitbridge", "Forbes (Mutare)", "Chirundu", "Plumtree", "Victoria Falls", "Harare Airport", "Bulawayo Airport", "Joshua Nkomo Airport"];
const SEVERITY_ORDER = { HIGH: 0, CRITICAL: 0, MEDIUM: 1, LOW: 2, INFO: 3 };
const named = v => !!(v && String(v).trim() && String(v).trim().toUpperCase() !== "SEE INVOICE");
const money = v => v != null ? Number(v).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—";
const extOf = n => (String(n || "").split(".").pop() || "").toUpperCase().slice(0, 4);

export default function BoeWorkspace({ onNavigate }) {
  const w = useBoeWorkflow();
  const {
    docText, setDocText, fileName, entryType, setEntryType, transport, setTransport, rbzRate, setRbzRate,
    portEntry, setPortEntry, incoterm, setIncoterm, setIncotermAuto, incotermNote, setIncotermNote,
    incotermPrompt, setIncotermPrompt, incotermPick, setIncotermPick, docLanguage, originalText, setOriginalText,
    translatedFrom, setTranslatedFrom, translating, translateDoc, freightInput, setFreightInput, docFreightInput,
    setDocFreightInput, insuranceInput, setInsuranceInput, chargesInput, setChargesInput, postImportInput,
    setPostImportInput, dutiesInPriceInput, setDutiesInPriceInput, taxClearance, setTaxClearance, origin, setOrigin,
    importerName, setImporterName, exporterName, setExporterName, exporterCountry, partiesNote, routeSuggestion,
    routeLegs, setRouteLegs, routeNote, setRouteNote, portTouchedRef, transportTouchedRef, shipmentId, setShipmentId,
    shipmentFiles, loading, stageIdx, result, error, xmlLoading, setXmlLoading, reviewItem, setReviewItem,
    dragging, setDragging, showWsModal, setShowWsModal, wsForm, setWsForm, wsSaving, wsSuccess, view, setView,
    fileLoading, fileWarning, progress, queuedJob, reviewData, setReviewData, setConfirmedRows, ingestData,
    fileRef, handleFile, run, handleClassificationApproved, saveAsWorksheet, user,
  } = w;

  /* ── stage (kept in the URL so a refresh or a shared link lands on the same step) ── */
  const [stage, setStageState] = useState(() => {
    const s = new URLSearchParams(window.location.search).get("stage");
    return STEPS.some(([k]) => k === s) ? s : "docs";
  });
  const setStage = useCallback((s) => {
    setStageState(s);
    const p = new URLSearchParams(window.location.search); p.set("stage", s);
    window.history.replaceState(null, "", `${window.location.pathname}?${p}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);
  useEffect(() => { if (loading) setStage("class"); }, [loading, setStage]);

  /* ── tariff book edition, shown next to the rates ── */
  const [tariffMeta, setTariffMeta] = useState(null);
  useEffect(() => {
    fetch("/api/process/tariff-meta", { credentials: "include" })
      .then(r => r.ok ? r.json() : null).then(d => d && setTariffMeta(d)).catch(() => {});
  }, []);

  /* ── line drawer ── */
  const [drawerIdx, setDrawerIdx] = useState(null);
  const [focusFilter, setFocusFilter] = useState(null);
  const lines = result?.line_items || [];
  const drawerItem = drawerIdx != null ? lines[drawerIdx] : null;
  const stepDrawer = useCallback(d => setDrawerIdx(i => i == null ? i : Math.max(0, Math.min(lines.length - 1, i + d))), [lines.length]);
  const closeDrawer = useCallback(() => setDrawerIdx(null), []);
  const openLine = useCallback((idx) => { setDrawerIdx(idx); }, []);

  /* ── derived facts (all from engine output or the forms) ── */
  const facts = useMemo(() => {
    const att = lines.filter(needsAttention);
    const alerts = (result?.compliance_alerts || []).slice().sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9));
    return {
      attention: att.length,
      unclassified: lines.filter(l => l.unclassified).length,
      prohibited: lines.filter(l => l.compliance_status === "PROHIBITED").length,
      review: lines.filter(l => l.review_required && !l.unclassified && l.compliance_status !== "PROHIBITED").length,
      cbca: lines.filter(l => l.cbca_required || String(l.compliance_status || "").includes("CBCA")).length,
      licence: lines.filter(l => l.import_licence_required || String(l.compliance_status || "").includes("LICENCE")).length,
      approved: lines.filter(l => l._hs_approved).length,
      high: alerts.filter(a => a.severity === "HIGH" || a.severity === "CRITICAL").length,
      alerts,
    };
  }, [lines, result]);
  const partiesNamed = result ? named(result.importer) && named(result.exporter) : named(importerName) && named(exporterName);
  const canRegister = !!(result?.ready_to_register && partiesNamed);
  const readRows = reviewData?.rows || [];
  const readValue = readRows.reduce((s, r) => s + (Number(r.value) || 0), 0);
  const missingShip = [
    !origin && "Country of origin", !named(importerName) && "Importer", !named(exporterName) && "Exporter", !taxClearance && "Tax clearance",
  ].filter(Boolean);
  const hasDoc = !!(reviewData || docText.trim());

  const stepState = {
    docs: fileLoading ? ["on", "Reading…"] : hasDoc ? (fileWarning ? ["attn", fileWarning.slice(0, 40)] : ["done", reviewData ? `${readRows.length.toLocaleString()} lines read` : "Text pasted"]) : ["", "Add the invoice"],
    ship: missingShip.length ? ["attn", `${missingShip.length} field${missingShip.length > 1 ? "s" : ""} to complete`] : ["done", "Complete"],
    class: loading ? ["", "Classifying…"] : result ? ["done", `${lines.length.toLocaleString()} lines classified`] : reviewData ? ["", `Confirm ${readRows.length.toLocaleString()} lines`] : ["", "Waiting for documents"],
    review: !result ? ["", "After classification"] : (facts.attention + facts.high) ? ["attn", `${facts.attention + facts.high} to resolve`] : ["done", "No open issues"],
    gen: !result ? ["", "After classification"] : canRegister ? ["done", "Ready to register"] : ["bad", "Blocked — checks open"],
  };

  /* ── next recommended step (real state only) ── */
  const next = (() => {
    if (!hasDoc) return { t: "Add the invoice", s: "Drop a PDF, Excel, Word, CSV or image — or paste the text", go: () => setStage("docs"), b: "Open" };
    if (loading) return { t: "Classification running", s: progress?.text || stages[stageIdx], go: () => setStage("class"), b: "View" };
    if (!result && missingShip.length) return { t: "Complete shipment details", s: `${missingShip.join(", ")} not set`, go: () => setStage("ship"), b: "Open" };
    if (!result) return { t: "Confirm lines & classify", s: reviewData ? "Check the lines read from the invoice, then classify" : "Generate the BOE from the pasted text", go: () => setStage("class"), b: "Go" };
    if (facts.attention) return { t: `Review ${facts.attention} flagged line${facts.attention > 1 ? "s" : ""}`, s: "Rates, controls or codes the engine could not settle", go: () => { setFocusFilter({ f: "attn", t: Date.now() }); setStage("class"); }, b: "Review" };
    if (facts.high) return { t: "Resolve blocking checks", s: `${facts.high} high-severity item${facts.high > 1 ? "s" : ""}`, go: () => setStage("review"), b: "Open" };
    if (!partiesNamed) return { t: "Name the importer and exporter", s: "The BOE still says “SEE INVOICE”", go: () => setStage("ship"), b: "Open" };
    return { t: "Generate the declaration", s: "All checks passed", go: () => setStage("gen"), b: "Go" };
  })();

  const [combine, setCombine] = useState(consolidatePreference);
  const toggleCombine = on => { setCombine(on); setConsolidatePreference(on); };
  const doXml = () => { setXmlLoading(true); try { downloadXml(result, rbzRate, { consolidate: combine }) } finally { setXmlLoading(false) } };
  const openWorksheet = () => { setWsForm({ importer: result?.importer || "", exporter: result?.exporter || "", invoice_number: "", transport_mode: transport.toLowerCase() }); setShowWsModal(true); };
  const initials = String(user?.full_name || user?.email || "U").split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(s => s[0].toUpperCase()).join("");
  const isAdmin = user?.role === "admin" || user?.role === "super_admin";

  return (
    <div className="bw">
      <div className="bw-shell">
        {/* ── Header ── */}
        <header className="bw-hdr">
          <div className="bw-brand"><img src="/media/lunaraeai_logo.png" alt="" />Lunarae</div>
          <div className="bw-sep bw-hide-s" />
          <div className="bw-title"><small className="bw-hide-s bw-hide-m">Dashboard / Declarations</small><b>BOE Intelligence</b></div>
          <span className="bw-chip violet bw-hide-s" title="New workspace — the classic page is still at /boe">Preview</span>
          {result
            ? <span className={`bw-chip ${canRegister ? "teal" : "amber"} bw-hide-s`}><span className="bw-dot" />{canRegister ? "Ready to register" : "Draft — checks open"}</span>
            : <span className="bw-chip gray bw-hide-s bw-hide-m">Draft · not generated</span>}
          <div className="bw-grow" />
          {onNavigate && <button className="bw-ghost bw-hide-s" onClick={() => onNavigate("boe")} title="Open the classic BOE page">Classic view</button>}
          {onNavigate && <button className="bw-ghost" onClick={() => onNavigate("home")}>← <span className="bw-hide-s">Dashboard</span></button>}
          <div className="bw-avatar" title={user?.full_name || ""}>{initials}</div>
        </header>

        {/* ── Stepper ── */}
        <nav className="bw-stepper" aria-label="BOE steps">
          {STEPS.map(([k, label], i) => {
            const [st, sub] = stepState[k];
            return (
              <button key={k} className={`bw-step ${st}${stage === k ? " on" : ""}`} onClick={() => setStage(k)} aria-current={stage === k ? "step" : undefined}>
                <span className="num">{st === "done" ? "✓" : i + 1}</span>
                <span className="lbl"><b>{label}</b><small>{sub}</small></span>
              </button>
            );
          })}
        </nav>

        <div className="bw-work">
          <main className="bw-main">
            {stage === "docs" && <DocumentsStage key="docs" {...{ fileRef, handleFile, dragging, setDragging, fileName, fileLoading, fileWarning, reviewData, docLanguage, translating, translateDoc, originalText, setOriginalText, translatedFrom, setTranslatedFrom, docText, setDocText, ingestData, setReviewData, isAdmin, readRows, readValue, setStage }} />}

            {stage === "ship" && (
              <div className="bw-stage bw-card">
                <div className="bw-card-h"><h3>Shipment details</h3><span className="sub">Read from the documents where printed — every field stays editable</span></div>
                <div className="bw-sec first"><h5>Declaration</h5><div className="bw-fields">
                  <Field label="Entry type"><select className="in" value={entryType} onChange={e => setEntryType(e.target.value)}>{ENTRY_TYPES.map(o => <option key={o}>{o}</option>)}</select></Field>
                  <Field label="Mode of transport (at border)" hint="The mode the goods cross the border in">
                    <select className="in" value={transport} onChange={e => { const v = e.target.value; transportTouchedRef.current = true; setTransport(v); setRouteNote(""); if (v === "Air" || v === "Sea") setRouteLegs([]); }}>{MODES.map(o => <option key={o}>{o}</option>)}</select>
                  </Field>
                  <Field label="Port of entry"><select className="in" value={portEntry} onChange={e => { portTouchedRef.current = true; setPortEntry(e.target.value); setRouteNote(""); }}>{PORTS.map(o => <option key={o}>{o}</option>)}</select></Field>
                  {routeSuggestion && <RoutePanel r={routeSuggestion} {...{ portEntry, transport, routeLegs, routeNote, setPortEntry, setTransport, setRouteLegs, setRouteNote }} />}
                  <Field label="Country of origin" need={!origin} hint={!origin && exporterCountry ? (() => {
                    const name = Object.keys(COUNTRY_CODES).find(k => COUNTRY_CODES[k] === exporterCountry);
                    return name ? <span className="warn">Exporter is in {name}. Origin is where the goods were made — often, not always, the exporter's country. <button type="button" className="bw-link" onClick={() => setOrigin(name)}>Use {name}</button></span> : "Required";
                  })() : !origin ? <span className="warn">Required</span> : null}>
                    <select className={`in${!origin ? " need" : ""}`} value={origin} onChange={e => setOrigin(e.target.value)}>
                      <option value="">— Select —</option>{Object.keys(COUNTRY_CODES).map(c => <option key={c}>{c}</option>)}
                    </select>
                  </Field>
                  <Field label="Importer / consignee" hint={named(importerName) ? null : <span className="warn">Not read from the invoice — the BOE will say “SEE INVOICE”</span>}>
                    <input className={`in${named(importerName) ? "" : " need"}`} value={importerName} onChange={e => setImporterName(e.target.value)} placeholder="Read from invoice" />
                  </Field>
                  <Field label="Exporter / supplier" hint={partiesNote ? <span className="ok">✓ {partiesNote}</span> : named(exporterName) ? null : <span className="warn">Not read from the invoice</span>}>
                    <input className={`in${named(exporterName) ? "" : " need"}`} value={exporterName} onChange={e => setExporterName(e.target.value)} placeholder="Read from invoice" />
                  </Field>
                  <Field label="Incoterm (on invoice)" hint={incotermNote ? <span className="ok">✓ {incotermNote}</span> : "Not set — read from the invoice, or you'll be asked before valuation"}>
                    <select className="in" value={incoterm} onChange={e => { setIncoterm(e.target.value); setIncotermAuto(false); setIncotermNote(""); }}>
                      <option value="">— Read from invoice —</option>{INCOTERMS.map(t => <option key={t}>{t}</option>)}
                    </select>
                  </Field>
                </div></div>
                <div className="bw-sec"><h5>Financial</h5><div className="bw-fields">
                  <Field label="Invoice freight (USD)"><input className="in" type="number" min="0" step="0.01" value={freightInput} onChange={e => setFreightInput(e.target.value)} placeholder="As on invoice" /></Field>
                  <Field label={transport === "Air" ? "AWB freight (USD)" : "B/L / manifest freight (USD)"}><input className="in" type="number" min="0" step="0.01" value={docFreightInput} onChange={e => setDocFreightInput(e.target.value)} placeholder="From transport document" /></Field>
                  <Field label="Insurance premium (USD)"><input className="in" type="number" min="0" step="0.01" value={insuranceInput} onChange={e => setInsuranceInput(e.target.value)} placeholder="From certificate" /></Field>
                  {PRE_BOARD_TERMS.includes(incoterm) && <Field label="Charges to on-board (USD)"><input className="in" type="number" min="0" step="0.01" value={chargesInput} onChange={e => setChargesInput(e.target.value)} placeholder="packing, loading…" /></Field>}
                  {DELIVERED_TERMS.includes(incoterm) && <Field label="Costs inside ZW (USD)"><input className="in" type="number" min="0" step="0.01" value={postImportInput} onChange={e => setPostImportInput(e.target.value)} placeholder="after the border" /></Field>}
                  {incoterm === "DDP" && <Field label="ZW duties in price (USD)"><input className="in" type="number" min="0" step="0.01" value={dutiesInPriceInput} onChange={e => setDutiesInPriceInput(e.target.value)} /></Field>}
                  <Field label="Tax clearance (ITF 263)" hint={!taxClearance ? <span className="warn">Not stated — flagged on the BOE</span> : null}>
                    <select className={`in${!taxClearance ? " need" : ""}`} value={taxClearance} onChange={e => setTaxClearance(e.target.value)}>
                      <option value="">— Not stated —</option><option value="yes">Valid ITF 263 held</option><option value="no">None — presumptive tax 20%</option>
                    </select>
                  </Field>
                  <Field label="RBZ rate (ZWG/USD)" hint={<span className="ok">● live rate loaded when available — editable</span>}><input className="in" type="number" step="0.01" value={rbzRate} onChange={e => setRbzRate(e.target.value)} /></Field>
                </div>
                  <div className="mini" style={{ marginTop: 12, lineHeight: 1.5 }}>
                    {transport === "Air"
                      ? "Air: the higher of invoice and AWB freight is used, but never more than 15% of FOB. No freight → 15% of FOB (covers insurance)."
                      : "Freight/insurance as given. Not given: 5% of FOB from SADC neighbours, 7.5% rest of Africa, 15% by sea or from overseas; insurance 1% (road, rail, sea, overseas)."}
                    {" "}The engine applies these and says which it used.
                  </div>
                </div>
                <div className="bw-sec"><h5>Shipment</h5><div className="bw-fields">
                  <Field label="Shipment file" hint="Optional — links the saved BOE to the file">
                    <select className="in" value={shipmentId} onChange={e => setShipmentId(e.target.value)}>
                      <option value="">— Not linked —</option>
                      {shipmentId && !shipmentFiles.some(s => String(s.id) === String(shipmentId)) && <option value={shipmentId}>Shipment #{shipmentId}</option>}
                      {shipmentFiles.map(s => <option key={s.id} value={s.id}>{s.reference}{s.customer_name ? ` · ${s.customer_name}` : ""}</option>)}
                    </select>
                  </Field>
                  <Field label="Shipping documents"><input className="in" value={fileName || (docText.trim() ? "Pasted text" : "")} readOnly placeholder="None yet" /></Field>
                </div></div>
                <div className="bw-pad" style={{ display: "flex", justifyContent: "flex-end", gap: 8, borderTop: "1px solid var(--line2)" }}>
                  <button className="bw-ghost" onClick={() => setStage("docs")}>← Documents</button>
                  <button className="bw-primary" onClick={() => setStage("class")} disabled={!hasDoc}>Continue to classification →</button>
                </div>
              </div>
            )}

            {stage === "class" && (
              <div className="bw-stage bw-stack">
                {loading ? <ProgressCard {...{ progress, queuedJob, stageIdx }} />
                  : error ? <ErrorCard error={error} />
                  : null}
                {!loading && result && view !== "review" && (
                  <>
                    <div className="bw-kpis">
                      <Kpi label="Lines classified" right={facts.approved ? `${facts.approved} approved` : ""} value={(lines.length - facts.unclassified).toLocaleString()} sub={facts.unclassified ? <span style={{ color: "var(--red)" }}>{facts.unclassified} not classified</span> : `of ${lines.length.toLocaleString()}`} bar={lines.length ? (lines.length - facts.unclassified) / lines.length : 0} color="#a9a2ff" />
                      <Kpi label="Need review" value={facts.attention.toLocaleString()} valueColor={facts.attention ? "var(--amber)" : "var(--teal)"} sub="flagged by the engine" bar={lines.length ? facts.attention / lines.length : 0} color="#f0b84b" onClick={facts.attention ? () => setFocusFilter({ f: "attn", t: Date.now() }) : undefined} />
                      <Kpi label="CBCA lines" right="SI 35/2024" value={facts.cbca.toLocaleString()} sub="Fourth Schedule" bar={lines.length ? facts.cbca / lines.length : 0} color="#7fd3c4" onClick={facts.cbca ? () => setFocusFilter({ f: "cbca", t: Date.now() }) : undefined} />
                      <Kpi label="Taxes payable" right="USD" value={money(result.totals?.total_duty_payable_usd)} sub="from the engine" />
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      {reviewData && <button className="bw-ghost sm" onClick={() => setView("review")}>✎ Edit invoice lines &amp; re-run</button>}
                      {tariffMeta?.as_of && <span className="mini">Duty rates: {tariffMeta.instruments?.[0] || "tariff book"}{tariffMeta.instruments?.length > 1 ? ` + ${tariffMeta.instruments.length - 1} amending SI${tariffMeta.instruments.length > 2 ? "s" : ""}` : ""}, consolidated to {tariffMeta.as_of}</span>}
                    </div>
                    <ResultsTable lines={lines} onOpen={openLine} selectedIndex={drawerIdx} focusFilter={focusFilter} />
                  </>
                )}
                {!loading && reviewData && (view === "review" || !result) && (
                  <div className="bw-card bw-pad">
                    <InvoiceReviewGrid
                      theme="light"
                      parseResult={reviewData}
                      filename={reviewData.filename}
                      onConfirm={(rows) => { setConfirmedRows(rows); run(rows); }}
                      onBack={() => result ? setView("results") : setStage("docs")}
                    />
                  </div>
                )}
                {!loading && !result && !reviewData && (
                  <div className="bw-card bw-empty" style={{ padding: "48px 24px" }}>
                    <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 600, color: "var(--ink)" }}>{docText.trim() ? "Ready to classify the pasted text" : "No invoice lines yet"}</div>
                    <div style={{ margin: "6px auto 16px", maxWidth: 440 }}>{docText.trim() ? "Lunarae reads the lines, values them by the Incoterm and classifies each one against the tariff book." : "Add the invoice in Documents first."}</div>
                    {docText.trim()
                      ? <button className="bw-primary" onClick={() => run()}>⚡ Generate BOE analysis</button>
                      : <button className="bw-primary" onClick={() => setStage("docs")}>Go to Documents</button>}
                  </div>
                )}
              </div>
            )}

            {stage === "review" && (
              <div className="bw-stage bw-stack">
                {!result ? <Waiting text="Review & compliance opens once the lines are classified." onGo={() => setStage("class")} /> : (
                  <>
                    <div className="bw-kpis">
                      <Kpi label="Need human review" value={facts.attention} valueColor={facts.attention ? "var(--amber)" : "var(--teal)"} sub="rate, control or code unsettled" />
                      <Kpi label="CBCA lines" value={facts.cbca} sub="SI 35/2024 Fourth Schedule" />
                      <Kpi label="Licences / permits" value={facts.licence} sub="from SI 59/2026 controls" />
                      <Kpi label="Prohibited" value={facts.prohibited} valueColor={facts.prohibited ? "var(--red)" : undefined} sub="must be resolved first" />
                    </div>
                    <div className="bw-card">
                      <div className="bw-card-h"><h3>Compliance checks</h3><span className="sub">{facts.alerts.length ? `${facts.alerts.length} item${facts.alerts.length > 1 ? "s" : ""} from the engine` : "No alerts"}</span></div>
                      <div className="bw-pad">
                        {facts.alerts.length === 0 && <div className="bw-box teal" style={{ marginBottom: 0 }}>No compliance alerts were raised for this BOE.</div>}
                        {facts.alerts.map((a, i) => {
                          const sev = a.severity === "HIGH" || a.severity === "CRITICAL" ? "CRITICAL" : a.severity === "MEDIUM" || a.severity === "LOW" ? "WARNING" : "INFO";
                          return (
                            <div key={i} className={`bw-alert ${sev}`}>
                              <span className={`bw-chip ${sev === "CRITICAL" ? "red" : sev === "WARNING" ? "amber" : "violet"}`} style={{ flex: "none" }}>{a.severity}</span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 600 }}>{a.item}</div>
                                <div style={{ color: "var(--ink2)", fontSize: 13 }}>{a.alert}</div>
                                {a.action_required && <div className="mini" style={{ marginTop: 3, color: "var(--ink)" }}>→ {a.action_required}</div>}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    {facts.attention > 0 && (
                      <div className="bw-card">
                        <div className="bw-card-h"><h3>Lines to review</h3><span className="sub">Open a line to see the rate source and warnings, then approve or change its code</span></div>
                        <div className="bw-pad" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {lines.map((l, i) => ({ l, i })).filter(({ l }) => needsAttention(l)).slice(0, 12).map(({ l, i }) => (
                            <button key={i} className="bw-ghost" style={{ justifyContent: "flex-start", textAlign: "left", whiteSpace: "normal" }} onClick={() => openLine(i)}>
                              <span className="bw-rowno" style={{ width: 40 }}>#{l.line_no}</span>
                              <span className="bw-hs" style={{ width: 92, flex: "none" }}>{l.hs_code || "—"}</span>
                              <span style={{ flex: 1, minWidth: 0 }}>{l.description}<span className="mini" style={{ display: "block" }}>{[...(l.duty_warnings || []), ...(l.control_warnings || [])][0] || "Flagged for review"}</span></span>
                            </button>
                          ))}
                          {facts.attention > 12 && <button className="bw-ghost sm" style={{ alignSelf: "flex-start" }} onClick={() => { setFocusFilter({ f: "attn", t: Date.now() }); setStage("class"); }}>See all {facts.attention} in the lines table →</button>}
                        </div>
                      </div>
                    )}
                    {result.valuation && (
                      <div className="bw-card">
                        <div className="bw-card-h"><h3>Customs value</h3><span className="sub">{result.valuation.incoterm}{result.valuation.mode ? ` · ${result.valuation.mode}` : ""}</span></div>
                        <div className="bw-pad">
                          <dl className="bw-kv" style={{ marginBottom: 0 }}>
                            <dt>FOB</dt><dd>{fmtUSD(result.valuation.fob)}</dd>
                            <dt>Freight</dt><dd>{fmtUSD(result.valuation.freight)} <span className="mini">{result.valuation.sources?.freight}</span></dd>
                            <dt>Insurance</dt><dd>{fmtUSD(result.valuation.insurance)} <span className="mini">{result.valuation.sources?.insurance}</span></dd>
                            <dt style={{ fontWeight: 600, color: "var(--ink)" }}>Value for duty (VDP)</dt><dd style={{ fontWeight: 700 }}>{fmtUSD(result.valuation.vdp)}</dd>
                            {Number(result.totals?.total_duty_forex_usd) > 0 && <><dt>Duty in foreign currency</dt><dd>{fmtUSD(result.totals.total_duty_forex_usd)}</dd></>}
                          </dl>
                        </div>
                      </div>
                    )}
                    {result.boe_notes && <div className="bw-box" style={{ background: "#fff" }}><h6>Processing notes</h6>{result.boe_notes}</div>}
                    {ingestData?.uploadId && <div className="bw-card bw-pad"><DocumentTimeline uploadId={ingestData.uploadId} /></div>}
                  </>
                )}
              </div>
            )}

            {stage === "gen" && (
              <div className="bw-stage bw-stack">
                {!result ? <Waiting text="The declaration is generated from the classified lines." onGo={() => setStage("class")} /> : (
                  <>
                    <div className="bw-card">
                      <div className="bw-card-h"><h3>Readiness checklist</h3><span className="sub">From the engine's checks on this BOE</span></div>
                      <div style={{ marginTop: 10 }}>
                        <Check ok={!facts.unclassified} label="All lines classified" detail={facts.unclassified ? `${facts.unclassified} line(s) not classified — their duty is not in the totals` : `${lines.length.toLocaleString()} lines`} bad />
                        <Check ok={!facts.prohibited} label="No prohibited goods" detail={facts.prohibited ? `${facts.prohibited} line(s) prohibited` : "None found"} bad />
                        <Check ok={!facts.review} label="Flagged lines reviewed" detail={facts.review ? `${facts.review} line(s) still flagged` : "None open"} />
                        <Check ok={!facts.high} label="No blocking alerts" detail={facts.high ? `${facts.high} high-severity alert(s)` : "None"} bad={!!facts.high} />
                        <Check ok={!!result.country_of_origin} label="Country of origin" detail={result.country_of_origin || "Not entered"} />
                        <Check ok={partiesNamed} label="Importer and exporter named" detail={partiesNamed ? `${result.importer} · ${result.exporter}` : "BOE still says “SEE INVOICE” — enter them in Shipment Details and re-run"} />
                        <Check ok={result.valuation_basis?.taxClearance != null} label="Tax clearance stated" detail={result.valuation_basis?.taxClearance == null ? "Not stated" : result.valuation_basis.taxClearance ? "ITF 263 held" : "None — presumptive tax applied"} />
                      </div>
                      <div className="bw-pad" style={{ borderTop: "1px solid var(--line2)", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                        <span className={`bw-chip ${canRegister ? "teal" : "amber"}`}><span className="bw-dot" />{canRegister ? "Ready to register" : "Not ready — resolve the open checks"}</span>
                      </div>
                    </div>
                    <div className="bw-card">
                      <div className="bw-card-h"><h3>Outputs</h3></div>
                      <div className="bw-pad" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12 }}>
                        <div className="bw-box" style={{ marginBottom: 0 }}>
                          <h6>ASYCUDA XML</h6>
                          <ConsolidationPanel lines={lines} origin={COUNTRY_CODES[result.country_of_origin] || ""} combine={combine} onToggle={toggleCombine} />
                          <div className="mini" style={{ margin: "8px 0 10px" }}>Taxation lines use the ASYCUDA tax codes set by your administrator.</div>
                          <button className={canRegister ? "bw-primary" : "bw-ghost"} onClick={doXml} disabled={xmlLoading}>{xmlLoading ? <span className="bw-spin" /> : "↓"} {canRegister ? "Download XML" : "Download draft XML"}</button>
                          {!canRegister && <div className="mini" style={{ marginTop: 6, color: "var(--amber)" }}>Draft: checks are still open. Do not submit until they are resolved.</div>}
                        </div>
                        <div className="bw-box" style={{ marginBottom: 0 }}>
                          <h6>Worksheet</h6>
                          <div style={{ marginBottom: 10 }}>Save the classified lines as a worksheet to export to Excel.</div>
                          <button className="bw-primary green" onClick={openWorksheet} disabled={!lines.length}>💾 Save as worksheet</button>
                          {wsSuccess && <div className="mini" style={{ marginTop: 6, color: "var(--teal)" }}>✓ Worksheet #{wsSuccess.worksheet_id} saved — open Worksheets to export.</div>}
                        </div>
                        <div className="bw-box" style={{ marginBottom: 0 }}>
                          <h6>ZIMRA BOE viewer</h6>
                          <div style={{ marginBottom: 10 }}>Open the SAD-style viewer to check the form layout.</div>
                          <button className="bw-ghost" onClick={() => onNavigate && onNavigate("zimra")} disabled={!onNavigate}>Open viewer →</button>
                        </div>
                      </div>
                      <div className="mini" style={{ padding: "0 18px 16px" }}>
                        {user?.company_id ? "A copy of each generated BOE is sent to BOE history in the background." : "BOE history needs a company account — this BOE is not saved to history."}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </main>

          {/* ── Contextual intelligence + summary ── */}
          <aside className="bw-side">
            <div className="bw-card bw-pad">
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <h4 style={{ margin: 0, fontFamily: "var(--display)", fontSize: 15, fontWeight: 600 }}>Calculation summary</h4>
                <span className="mini" style={{ marginLeft: "auto" }}>USD</span>
              </div>
              {reviewData && !result && <SumRow label={`Lines read (${readRows.length.toLocaleString()})`} v={money(readValue)} />}
              {reviewData?.invoiceTotal != null && !result && <SumRow label={`Invoice total${reviewData.invoiceTotalSource === "sheet" ? " (sheet)" : ""}`} v={money(reviewData.invoiceTotal)} />}
              <SumRow label="Customs value (VDP)" v={result ? money(result.totals?.total_cif_usd) : null} />
              <SumRow label="Customs duty" v={result ? money(result.totals?.total_customs_duty_usd) : null} />
              {result && Number(result.totals?.total_excise_usd) > 0 && <SumRow label="Excise" v={money(result.totals.total_excise_usd)} />}
              {result && Number(result.totals?.total_surtax_usd) > 0 && <SumRow label="Surtax" v={money(result.totals.total_surtax_usd)} />}
              <SumRow label="VAT" v={result ? money(result.totals?.total_vat_usd) : null} />
              {result && Number(result.totals?.total_vehicle_surcharge_usd) > 0 && <SumRow label="Vehicle surcharge" v={money(result.totals.total_vehicle_surcharge_usd)} />}
              {result && Number(result.totals?.total_presumptive_tax_usd) > 0 && <SumRow label="Presumptive tax" v={money(result.totals.total_presumptive_tax_usd)} />}
              <div className="bw-sum-big">
                <span style={{ fontWeight: 600 }}>Total payable</span>
                {result ? <b>{fmtUSD(result.totals?.total_duty_payable_usd)}</b> : <span className="bw-pending" />}
              </div>
              <div className="mini" style={{ marginTop: 8, display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span>ZWG @ {rbzRate}</span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>{result ? `ZWG ${money(result.totals?.total_duty_payable_zwg)}` : "—"}</span>
              </div>
              <div className="mini" style={{ marginTop: 8, lineHeight: 1.5 }}>
                {result ? "Figures from the Zimbabwe customs engine." : "Taxes are calculated by the engine after classification — nothing is estimated here."}
                {tariffMeta?.as_of && <> Tariff consolidated to {tariffMeta.as_of}.</>}
              </div>
            </div>
            <div className="bw-card bw-ai">
              <div className="bw-ai-h">
                <div className="bw-ai-mark"><svg width="14" height="14" viewBox="0 0 24 24" fill="#fff"><path d="M12 2l2.2 6.6L21 11l-6.8 2.4L12 20l-2.2-6.6L3 11l6.8-2.4z" /></svg></div>
                <h4>Lunarae Intelligence</h4>
              </div>
              <p>{result ? `${lines.length.toLocaleString()} lines classified against the tariff book.` : reviewData ? `${readRows.length.toLocaleString()} lines read from ${fileName || "the document"}.` : "Checks appear here as you work."}</p>
              <Insights {...{ result, facts, fileWarning, docLanguage, originalText, missingShip, routeSuggestion, reviewData, setStage, setFocusFilter, incoterm, incotermNote, translateDoc, translating }} />
              <div className="bw-next">
                <div style={{ minWidth: 0 }}><small>Next recommended step</small><div style={{ fontWeight: 600 }}>{next.t}</div><small>{next.s}</small></div>
                <button onClick={next.go}>{next.b}</button>
              </div>
            </div>

          </aside>
        </div>
      </div>

      {/* ── Mobile summary bar ── */}
      <div className="bw-msum">
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 11, color: "#aab4c8" }}>{result ? "Total payable" : next.t}</div>
          <div style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{result ? fmtUSD(result.totals?.total_duty_payable_usd) : (loading ? "Classifying…" : "Taxes after classification")}</div>
        </div>
        <button onClick={next.go} style={{ marginLeft: "auto", border: "none", background: "#fff", color: "#0f1b33", borderRadius: 10, padding: "8px 12px", fontWeight: 600 }}>{next.b}</button>
      </div>

      <LineDrawer item={drawerItem} index={drawerIdx ?? 0} total={lines.length} tariffMeta={tariffMeta}
        onClose={closeDrawer} onStep={stepDrawer}
        onReview={() => drawerItem && setReviewItem({ item: drawerItem, index: drawerIdx })} />

      {reviewItem && (
        <ClassificationReviewModal
          item={reviewItem.item}
          userFullName={user?.full_name || ""}
          onClose={() => setReviewItem(null)}
          onApproved={(approvedHs) => handleClassificationApproved(reviewItem.index, approvedHs)}
        />
      )}

      {showWsModal && (
        <div className="bw-modal-bg" onClick={() => setShowWsModal(false)}>
          <div className="bw-modal" onClick={e => e.stopPropagation()} role="dialog" aria-label="Save as worksheet">
            <h4>Save as worksheet</h4>
            <div className="mini" style={{ marginBottom: 16 }}>Shipment details are optional — defaults are pulled from the invoice.</div>
            {[["importer", "Importer / consignee", "e.g. Acme Ltd"], ["exporter", "Exporter / shipper", "e.g. Shenzhen Co."], ["invoice_number", "Invoice number", "e.g. INV-2025-001"], ["transport_mode", "Transport mode", "e.g. air, sea, road"]].map(([key, label, ph]) => (
              <div key={key} className="bw-f" style={{ marginBottom: 12 }}>
                <label>{label}</label>
                <input className="in" value={wsForm[key]} onChange={e => setWsForm(f => ({ ...f, [key]: e.target.value }))} placeholder={ph} />
              </div>
            ))}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
              <button className="bw-ghost" onClick={() => setShowWsModal(false)}>Cancel</button>
              <button className="bw-primary green" onClick={saveAsWorksheet} disabled={wsSaving}>{wsSaving ? <><span className="bw-spin" /> Saving…</> : "💾 Save worksheet"}</button>
            </div>
          </div>
        </div>
      )}

      {incotermPrompt && (
        <div className="bw-modal-bg">
          <div className="bw-modal" role="dialog" aria-label="Choose the Incoterm">
            <h4>Which Incoterm is on this invoice?</h4>
            <div style={{ fontSize: 13, color: "var(--ink2)", lineHeight: 1.6, margin: "6px 0 12px" }}>
              {incotermPrompt.ambiguous
                ? `The invoice mentions more than one term (${incotermPrompt.candidates.join(", ")}). Choose the one the goods were sold on.`
                : "No Incoterm was found on the invoice. Choose the term the goods were sold on — it decides how the invoice value is converted to the customs value."}
            </div>
            <div className="bw-f"><select className="in" value={incotermPick} onChange={e => setIncotermPick(e.target.value)}>
              <option value="">— Select —</option>{INCOTERMS.map(t => <option key={t}>{t}</option>)}
            </select></div>
            <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
              <button className="bw-ghost" style={{ flex: 1, justifyContent: "center" }} onClick={() => setIncotermPrompt(null)}>Cancel</button>
              <button className="bw-primary" style={{ flex: 1 }} disabled={!incotermPick}
                onClick={() => { const p = incotermPrompt; setIncotermPrompt(null); setIncoterm(incotermPick); setIncotermAuto(false); setIncotermNote(""); run(p.rows, incotermPick); }}>
                Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Documents stage ─────────────────────────────────────────────────── */
function DocumentsStage({ fileRef, handleFile, dragging, setDragging, fileName, fileLoading, fileWarning, reviewData, docLanguage, translating, translateDoc, originalText, setOriginalText, translatedFrom, setTranslatedFrom, docText, setDocText, ingestData, setReviewData, isAdmin, readRows, readValue, setStage }) {
  const [showText, setShowText] = useState(false);
  const cur = reviewData?.currency || "USD";
  const total = reviewData?.invoiceTotal;
  const gap = total != null ? readValue - total : null;
  const sheets = Array.isArray(reviewData?.sheets) && reviewData.sheets.length > 1 ? reviewData.sheets : null;
  return (
    <div className="bw-stage bw-card">
      <div className="bw-card-h"><h3>Documents</h3><span className="sub">Invoice, packing list or worksheet · PDF, Excel, CSV, Word, images</span></div>
      <div className={`bw-drop${dragging ? " drag" : ""}`} role="button" tabIndex={0}
        onClick={() => fileRef.current?.click()} onKeyDown={e => (e.key === "Enter" || e.key === " ") && fileRef.current?.click()}
        onDrop={e => { e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files[0]); }}
        onDragOver={e => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}>
        <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.csv,.xml,.xlsx,.xls,.jpg,.jpeg,.png,.tiff,.tif,.webp,image/*" style={{ display: "none" }} onChange={e => handleFile(e.target.files[0])} />
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#6d5dfc" strokeWidth="1.6"><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
        <div style={{ marginTop: 8 }}><b>{fileName ? "Drop another file to replace it" : "Drop invoice files here"}</b></div>
        <div className="mini" style={{ marginTop: 4 }}>or <u>browse</u> · PDF · DOCX · XLSX · CSV · JPG · PNG · TXT · scanned documents are read with OCR</div>
      </div>

      {fileName && (
        <div className="bw-doc">
          <div className="ft">{extOf(fileName)}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b style={{ overflowWrap: "anywhere" }}>{fileName}</b>
            <div className="mini">
              {fileLoading ? "Reading…" : reviewData ? `${readRows.length.toLocaleString()} lines read${reviewData.parsedBy ? ` with ${reviewData.parsedBy}` : ""}${reviewData.rowsRejected ? ` · ${reviewData.rowsRejected} non-item lines skipped` : ""}` : "Text extracted"}
            </div>
            {sheets && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
              {sheets.map(s => <span key={s.name} className={`bw-chip ${(reviewData.sheetChoice?.selected || []).includes(s.name) ? "violet" : "gray"}`}>{(reviewData.sheetChoice?.selected || []).includes(s.name) ? "● " : ""}{s.name} · {s.lines.toLocaleString()} lines · {cur} {money(s.lineSum)}</span>)}
            </div>}
          </div>
          {fileLoading ? <span className="bw-chip violet"><span className="bw-spin dark" /> Reading</span>
            : reviewData ? <span className="bw-chip teal"><span className="bw-dot" />Extracted</span>
            : <span className="bw-chip gray">Loaded</span>}
          {gap != null && Math.abs(gap) >= 0.05 && <span className="bw-chip red"><span className="bw-dot" />Total mismatch</span>}
        </div>
      )}

      <div className="bw-pad" style={{ paddingTop: 4 }}>
        {fileWarning && <div className="bw-box amber"><h6>Reading notes</h6>{fileWarning}</div>}
        {gap != null && Math.abs(gap) >= 0.05 && (
          <div className="bw-box red"><h6>Totals check</h6>
            Lines add up to <b>{cur} {money(readValue)}</b>, but the invoice total{reviewData.invoiceTotalSource === "sheet" ? " on the sheet" : ""} says <b>{cur} {money(total)}</b> — <b style={{ color: "var(--red)" }}>{cur} {money(Math.abs(gap))} {gap < 0 ? "short" : "over"}</b>. Check the lines (or the supplier's total) before declaring.
          </div>
        )}
        {gap != null && Math.abs(gap) < 0.05 && <div className="bw-box teal"><h6>Totals check</h6>Lines add up to the invoice total ({cur} {money(total)}).</div>}
        {docLanguage && !docLanguage.isEnglish && (
          <div className="bw-box violet"><h6>Language</h6>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ flex: 1, minWidth: 200 }}>This invoice looks like <b>{docLanguage.name}</b>. The text is sent to the AI translation service; numbers are kept as written and checked afterwards.</span>
              <button className="bw-primary" disabled={translating} onClick={translateDoc}>{translating ? <><span className="bw-spin" /> Translating…</> : "Translate to English"}</button>
            </div>
          </div>
        )}
        {originalText && (
          <div className="bw-box teal" style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ flex: 1 }}>🌐 Translated from {translatedFrom}</span>
            <button className="bw-ghost sm" onClick={() => { setDocText(originalText); setOriginalText(""); setTranslatedFrom(""); }}>Restore original</button>
          </div>
        )}
        {ingestData && (() => {
          const repairs = (ingestData.rows || reviewData?.rows || []).filter(r => r.repairSuggestions?.length).length;
          const score = ingestData.readiness?.score;
          return (
            <details className="bw-details">
              <summary>
                <b style={{ color: "var(--ink)" }}>▸ Document insights</b>
                {score != null && <span>Readiness <b style={{ color: score >= 80 ? "var(--teal)" : score >= 60 ? "var(--amber)" : "var(--red)" }}>{score}/100</b></span>}
                {repairs > 0 && <span style={{ color: "var(--amber)" }}>{repairs} repair suggestion{repairs > 1 ? "s" : ""}</span>}
              </summary>
              <div style={{ padding: "4px 12px 12px" }}>
                {ingestData.readiness && <ReadinessScore readiness={ingestData.readiness} />}
                {ingestData.uploadId && <DocumentTimeline uploadId={ingestData.uploadId} />}
                {(ingestData.rows || reviewData?.rows || []).some(r => r.repairSuggestions?.length) && (
                  <RepairSuggestions rows={ingestData.rows || reviewData.rows} uploadId={ingestData.uploadId} supplierName={reviewData?.supplier}
                    onRepaired={rows => setReviewData(prev => ({ ...prev, rows }))} />
                )}
                {isAdmin && <DebugPanel extraction={ingestData.extractionResult} layoutInfo={ingestData.layoutInfo} parseResult={ingestData.parseResult}
                  validationSummary={ingestData.validationSummary} docType={ingestData.docType} readiness={ingestData.readiness} rows={ingestData.rows} processingMs={ingestData.processingMs} />}
              </div>
            </details>
          );
        })()}
        <details className="bw-details" open={showText || (!fileName && !!docText)} onToggle={e => setShowText(e.currentTarget.open)}>
          <summary><b style={{ color: "var(--ink)" }}>▸ {fileName ? "Document text" : "Or paste invoice text"}</b><span className="mini">{docText ? `${docText.length.toLocaleString()} characters` : "Paste invoice or packing list text"}</span></summary>
          <div style={{ padding: "0 12px 12px" }}>
            <textarea className="bw-text" value={docText} onChange={e => setDocText(e.target.value)} placeholder="Paste invoice / packing list text…" />
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}><button className="bw-ghost sm" onClick={() => setDocText("")} disabled={!docText}>Clear</button></div>
          </div>
        </details>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button className="bw-primary" onClick={() => setStage("ship")} disabled={!(reviewData || docText.trim())}>Continue to shipment details →</button>
        </div>
      </div>
    </div>
  );
}

/* ── small pieces ─────────────────────────────────────────────────────── */
function Field({ label, hint, children }) {
  return (
    <div className="bw-f">
      <label>{label}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

function RoutePanel({ r, portEntry, transport, routeLegs, routeNote, setPortEntry, setTransport, setRouteLegs, setRouteNote }) {
  const path = r.gateway && r.legs.length > 1 ? `${r.legs[0]} → ${r.gateway} → ${r.legs.slice(1).join(" → ")}` : r.legs.join(" → ");
  const differs = (r.portOfEntry && r.portOfEntry !== portEntry) || (r.borderMode && r.borderMode !== transport);
  const apply = (mode) => { if (r.portOfEntry) setPortEntry(r.portOfEntry); if (mode) setTransport(mode); setRouteLegs(r.legs || []); setRouteNote("Applied from the invoice route"); };
  return (
    <div className="bw-route">
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--violet)", marginBottom: 4 }}>
        Route{r.legs.length > 1 ? " · multimodal" : ""}{r.corridor ? ` · ${r.corridor}` : ""}
      </div>
      <div style={{ fontWeight: 600, color: "var(--ink)" }}>{path}</div>
      {r.portOfEntry && <div>Usual port of entry: <b>{r.portOfEntry}</b> · mode at border: <b>{r.borderMode}</b>{r.altBorderMode ? ` (or ${r.altBorderMode})` : ""}</div>}
      {!r.portOfEntry && r.borderMode === "Air" && <div>Air freight — choose the airport of entry.</div>}
      {r.legs.length > 1 && routeLegs.includes("Sea") && <div className="mini">The BOE declares the mode at the border; freight and insurance defaults use the sea leg.</div>}
      <div className="mini">Read from the invoice — {r.reason}</div>
      {routeNote && <div style={{ color: r.confidence === "high" ? "var(--teal)" : "var(--amber)", fontSize: 12, marginTop: 2 }}>{r.confidence === "high" ? "✓ " : "⚠ "}{routeNote}</div>}
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
        {differs && <button type="button" className="bw-ghost sm" onClick={() => apply(r.borderMode)}>Use {r.portOfEntry ? `${r.portOfEntry} / ` : ""}{r.borderMode}</button>}
        {r.altBorderMode && transport !== r.altBorderMode && <button type="button" className="bw-ghost sm" onClick={() => apply(r.altBorderMode)}>By {r.altBorderMode.toLowerCase()} instead</button>}
      </div>
    </div>
  );
}

function Kpi({ label, right, value, valueColor, sub, bar, color, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag className="bw-card bw-kpi" onClick={onClick} style={onClick ? { textAlign: "left", cursor: "pointer", font: "inherit", color: "inherit" } : undefined}>
      <small>{label}{right ? <span>{right}</span> : null}</small>
      <b style={valueColor ? { color: valueColor } : undefined}>{value}</b>
      {sub && <div className="mini">{sub}</div>}
      {bar != null && color && <div className="bw-bar"><i style={{ width: `${Math.max(2, Math.min(100, bar * 100))}%`, background: color }} /></div>}
    </Tag>
  );
}

function SumRow({ label, v }) {
  return <div className="bw-sum-row"><span>{label}</span>{v == null ? <span className="bw-pending" /> : <b>{v}</b>}</div>;
}

function Check({ ok, label, detail, bad }) {
  return (
    <div className="bw-check">
      <span className={`ic ${ok ? "ok" : bad ? "bad" : "warn"}`}>{ok ? "✓" : "!"}</span>
      <div style={{ minWidth: 0 }}><div style={{ fontWeight: 600 }}>{label}</div><div className="mini">{detail}</div></div>
    </div>
  );
}

function Waiting({ text, onGo }) {
  return (
    <div className="bw-card bw-empty" style={{ padding: "48px 24px" }}>
      <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 600, color: "var(--ink)" }}>Nothing to show yet</div>
      <div style={{ margin: "6px auto 16px", maxWidth: 440 }}>{text}</div>
      <button className="bw-primary" onClick={onGo}>Go to classification</button>
    </div>
  );
}

function ProgressCard({ progress, queuedJob, stageIdx }) {
  const pct = progress?.pct ?? null;
  return (
    <div className="bw-card bw-progress">
      <div className="bw-orb" />
      <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 600 }}>Classifying your invoice</div>
      <div style={{ color: "var(--ink2)", marginTop: 4 }}>{progress?.text || stages[stageIdx]}</div>
      {progress?.detail && <div className="mini" style={{ marginTop: 2 }}>{progress.detail}{progress.retries ? ` · ${progress.retries} retries` : ""}</div>}
      {pct != null && <div className="bw-pbar"><i style={{ width: `${pct}%` }} /></div>}
      {queuedJob && <div className="mini" style={{ marginTop: 10 }}>Background job {queuedJob.jobId} · {queuedJob.status} · {queuedJob.processed}/{queuedJob.total} items — you can leave this page open.</div>}
    </div>
  );
}

function ErrorCard({ error }) {
  return (
    <div className="bw-box red" style={{ background: "#fff" }}>
      <h6>Could not generate the BOE</h6>
      <div style={{ whiteSpace: "pre-wrap" }}>{error}</div>
      <div className="mini" style={{ marginTop: 6 }}>Large invoices (50+ items) use the hybrid classification engine automatically; invoices over 1000 items are queued for background processing.</div>
    </div>
  );
}

function Insights({ result, facts, fileWarning, docLanguage, originalText, missingShip, routeSuggestion, reviewData, setStage, setFocusFilter, incoterm, incotermNote, translateDoc, translating }) {
  const items = [];
  const add = (tone, title, sub, go) => items.push({ tone, title, sub, go });
  if (result) {
    if (facts.unclassified) add("bad", `${facts.unclassified} line(s) not classified`, "Their duty is not in the totals — re-run", () => setStage("class"));
    if (facts.prohibited) add("bad", `${facts.prohibited} prohibited line(s)`, "Resolve before registering", () => { setFocusFilter({ f: "attn", t: Date.now() }); setStage("class"); });
    if (facts.review) add("warn", `${facts.review} line(s) need review`, "Rate, specific duty, excise, licence or code", () => { setFocusFilter({ f: "attn", t: Date.now() }); setStage("class"); });
    if (facts.cbca) add("info", `${facts.cbca} CBCA line(s)`, "SI 35/2024 — certificate of conformity may be needed", () => { setFocusFilter({ f: "cbca", t: Date.now() }); setStage("class"); });
    if (facts.licence) add("info", `${facts.licence} line(s) need a licence`, "From SI 59/2026 controls", () => setStage("review"));
    const valWarn = (result.compliance_alerts || []).filter(a => a.item === "Customs value");
    if (valWarn.length) add(valWarn.some(a => a.severity === "HIGH") ? "bad" : "warn", "Customs value", valWarn[0].alert, () => setStage("review"));
    if (!items.length) add("ok", "No open issues", "All engine checks passed", () => setStage("gen"));
  } else {
    if (fileWarning) add("warn", "Reading notes", fileWarning, () => setStage("docs"));
    if (docLanguage && !docLanguage.isEnglish && !originalText) add("info", `Invoice looks like ${docLanguage.name}`, translating ? "Translating…" : "Translate to English before classifying", translateDoc);
    if (missingShip.length) add("warn", `${missingShip.length} shipment field(s) to complete`, missingShip.join(", "), () => setStage("ship"));
    if (!incoterm && reviewData) add("info", "Incoterm not found", "You'll be asked before the customs value is worked out", () => setStage("ship"));
    else if (incotermNote) add("ok", `Incoterm ${incoterm}`, incotermNote, () => setStage("ship"));
    if (routeSuggestion?.portOfEntry) add("info", `Route via ${routeSuggestion.gateway || routeSuggestion.portOfEntry}`, `Usual entry: ${routeSuggestion.portOfEntry} · ${routeSuggestion.borderMode}`, () => setStage("ship"));
  }
  const tone = { bad: ["var(--red-soft)", "var(--red)", "!"], warn: ["var(--amber-soft)", "var(--amber)", "!"], info: ["var(--violet-soft)", "var(--violet)", "i"], ok: ["var(--teal-soft)", "var(--teal)", "✓"] };
  return items.slice(0, 6).map((x, i) => (
    <button key={i} className="bw-issue" onClick={x.go}>
      <span className="ic" style={{ background: tone[x.tone][0], color: tone[x.tone][1] }}>{tone[x.tone][2]}</span>
      <div style={{ minWidth: 0 }}><b>{x.title}</b><span style={{ display: "block", overflowWrap: "anywhere" }}>{x.sub}</span></div>
    </button>
  ));
}
