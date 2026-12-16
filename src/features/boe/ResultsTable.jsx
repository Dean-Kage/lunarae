/* Classified BOE lines — windowed table (thousands of lines stay smooth), filters, search, sort,
   go-to-line, keyboard navigation, mobile cards and a detail drawer. Shows only what the engine
   returned for each line: nothing here calculates a rate, a tax or a confidence. */
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { fmtUSD, fmtPct } from "./boeLogic.js";

const ROW_H = 44;
const OVERSCAN = 10;

const STATUS_LABEL = {
  CLEAR: "Clear", CBCA_REQUIRED: "CBCA", "CBCA+LICENCE": "CBCA + licence",
  LICENCE_REQUIRED: "Licence", PROHIBITED: "Prohibited", FLAGGED: "Flagged",
};

export function lineStatus(it) {
  if (it.unclassified) return { k: "bad", label: "Not classified" };
  if (it.compliance_status === "PROHIBITED") return { k: "bad", label: "Prohibited" };
  if (it.review_required) return { k: "warn", label: "Needs review" };
  if (it._hs_approved) return { k: "ok", label: "Approved" };
  if (it.compliance_status === "CLEAR") return { k: "ok", label: "Clear" };
  return { k: "sug", label: STATUS_LABEL[it.compliance_status] || it.compliance_status || "—" };
}
export const needsAttention = it => !!(it.unclassified || it.review_required || it.compliance_status === "PROHIBITED");
const isCbca = it => !!(it.cbca_required || String(it.compliance_status || "").includes("CBCA"));
const isLic = it => !!(it.import_licence_required || String(it.compliance_status || "").includes("LICENCE"));

const FILTERS = [
  ["all", "All", () => true],
  ["attn", "Needs review", needsAttention],
  ["cbca", "CBCA", isCbca],
  ["lic", "Licence", isLic],
  ["clear", "Clear", it => !needsAttention(it) && it.compliance_status === "CLEAR"],
];

const COLS = [
  { k: "line_no", label: "#", w: 52, num: true },
  { k: "description", label: "Description" },
  { k: "hs_code", label: "HS code", w: 118 },
  { k: "quantity", label: "Qty", w: 70, num: true },
  { k: "cif_value_usd", label: "CIF (USD)", w: 112, num: true },
  { k: "duty_rate", label: "Duty", w: 72, num: true },
  { k: "total_duty_usd", label: "Taxes (USD)", w: 116, num: true },
  { k: "_ctl", label: "Controls", w: 92, nosort: true },
  { k: "confidence", label: "Confidence", w: 104 },
  { k: "_st", label: "Status", w: 130, nosort: true },
];

function Conf({ v, approved }) {
  if (v == null) return <span className="mini">{approved ? "Approved" : "—"}</span>;
  const c = v >= 95 ? "#0f9d8a" : v >= 80 ? "#c77c0a" : "#d6455d";
  return <span className="bw-conf"><i style={{ "--w": `${Math.max(0, Math.min(100, v))}%`, "--c": c }} />{v}%</span>;
}

function Controls({ it }) {
  const tags = [];
  if (isCbca(it)) tags.push(<span key="c" className="bw-chip gold" style={{ padding: "2px 7px", fontSize: 11 }}>CBCA</span>);
  if (isLic(it)) tags.push(<span key="l" className="bw-chip amber" style={{ padding: "2px 7px", fontSize: 11 }}>Lic</span>);
  return tags.length ? <span style={{ display: "inline-flex", gap: 4 }}>{tags}</span> : <span className="mini">—</span>;
}

export default function ResultsTable({ lines, onOpen, selectedIndex, focusFilter }) {
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState({ k: "line_no", dir: 1 });
  const [goto, setGoto] = useState("");
  const [flash, setFlash] = useState(null);
  const [cursor, setCursor] = useState(0);
  const wrapRef = useRef(null);
  const [scroll, setScroll] = useState({ top: 0, h: 600 });

  useEffect(() => { if (focusFilter) setFilter(focusFilter.f); }, [focusFilter]);

  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([k, , fn]) => [k, lines.reduce((n, it) => n + (fn(it) ? 1 : 0), 0)])), [lines]);

  const view = useMemo(() => {
    const fn = (FILTERS.find(f => f[0] === filter) || FILTERS[0])[2];
    const needle = q.trim().toLowerCase();
    const digits = needle.replace(/[.\s]/g, "");
    let out = [];
    lines.forEach((it, index) => {
      if (!fn(it)) return;
      if (needle) {
        const inDesc = String(it.description || "").toLowerCase().includes(needle);
        const inHs = digits && /^\d+$/.test(digits) && String(it.hs_code || "").replace(/\D/g, "").startsWith(digits);
        if (!inDesc && !inHs && String(it.line_no) !== needle) return;
      }
      out.push({ it, index });
    });
    const { k, dir } = sort;
    out.sort((a, b) => {
      const x = a.it[k], y = b.it[k];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir;
    });
    return out;
  }, [lines, filter, q, sort]);

  useEffect(() => { setCursor(c => Math.min(c, Math.max(0, view.length - 1))); }, [view.length]);

  const onScroll = useCallback(e => setScroll({ top: e.currentTarget.scrollTop, h: e.currentTarget.clientHeight }), []);
  useEffect(() => {
    const el = wrapRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setScroll(s => ({ ...s, h: el.clientHeight })));
    ro.observe(el); return () => ro.disconnect();
  }, []);

  const start = Math.max(0, Math.floor(scroll.top / ROW_H) - OVERSCAN);
  const end = Math.min(view.length, Math.ceil((scroll.top + scroll.h) / ROW_H) + OVERSCAN);

  const scrollTo = useCallback((pos) => {
    const el = wrapRef.current; if (!el) return;
    const top = pos * ROW_H, bottom = top + ROW_H, head = 40;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (bottom + head > el.scrollTop + el.clientHeight) el.scrollTop = bottom + head - el.clientHeight;
  }, []);

  const jump = () => {
    const n = Number(goto); if (!n) return;
    let pos = view.findIndex(v => Number(v.it.line_no) === n);
    if (pos < 0) { setFilter("all"); setQ(""); setPendingJump(n); return; }
    land(pos);
  };
  const [pendingJump, setPendingJump] = useState(null);
  const land = (pos) => {
    setCursor(pos);
    const el = wrapRef.current; if (el) el.scrollTop = Math.max(0, pos * ROW_H - el.clientHeight / 3);
    setFlash(view[pos]?.index ?? null); setTimeout(() => setFlash(null), 1300);
  };
  useEffect(() => {
    if (pendingJump == null) return;
    const pos = view.findIndex(v => Number(v.it.line_no) === pendingJump);
    setPendingJump(null);
    if (pos >= 0) land(pos);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, pendingJump]);

  const nextIssue = () => {
    const from = cursor + 1;
    const pos = [...view.slice(from), ...view.slice(0, from)].findIndex(v => needsAttention(v.it));
    if (pos < 0) return;
    land((from + pos) % view.length);
  };

  const onKey = (e) => {
    if (!view.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const c = Math.max(0, Math.min(view.length - 1, cursor + (e.key === "ArrowDown" ? 1 : -1)));
      setCursor(c); scrollTo(c);
    } else if (e.key === "Enter") {
      e.preventDefault(); const v = view[cursor]; if (v) onOpen(v.index);
    }
  };

  const sortBy = (c) => { if (c.nosort) return; setSort(s => s.k === c.k ? { k: c.k, dir: -s.dir } : { k: c.k, dir: 1 }); };

  return (
    <div className="bw-card">
      <div className="bw-toolbar">
        {FILTERS.map(([k, label]) => (
          <button key={k} className={`bw-fchip${filter === k ? " on" : ""}`} onClick={() => setFilter(k)} aria-pressed={filter === k}>
            {label} <b>{counts[k].toLocaleString()}</b>
          </button>
        ))}
        <button className="bw-ghost sm" onClick={nextIssue} disabled={!counts.attn} title="Jump to the next line that needs review">Next issue ↓</button>
        <span className="bw-goto bw-hide-s">Go to #
          <input inputMode="numeric" value={goto} onChange={e => setGoto(e.target.value.replace(/\D/g, ""))} onKeyDown={e => e.key === "Enter" && jump()} aria-label="Go to line number" />
        </span>
        <div className="bw-search">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search lines or HS code" aria-label="Search lines" />
        </div>
      </div>

      <div className="bw-tablewrap" ref={wrapRef} onScroll={onScroll} tabIndex={0} onKeyDown={onKey} aria-label="Classified lines — use arrow keys and Enter">
        <table className="bw-table">
          <colgroup>{COLS.map(c => <col key={c.k} style={c.w ? { width: c.w } : undefined} />)}</colgroup>
          <thead>
            <tr>{COLS.map(c => (
              <th key={c.k} className={`${c.num ? "num " : ""}${c.nosort ? "" : "sort"}`} onClick={() => sortBy(c)} aria-sort={sort.k === c.k ? (sort.dir > 0 ? "ascending" : "descending") : undefined}>
                {c.label}{sort.k === c.k ? (sort.dir > 0 ? " ↑" : " ↓") : ""}
              </th>
            ))}</tr>
          </thead>
          <tbody>
            {start > 0 && <tr style={{ height: start * ROW_H }}><td colSpan={COLS.length} style={{ padding: 0, border: 0 }} /></tr>}
            {view.slice(start, end).map(({ it, index }, i) => {
              const pos = start + i; const st = lineStatus(it);
              const warn = [...(it.duty_warnings || []), ...(it.control_warnings || [])][0];
              return (
                <tr key={index} className={`row${selectedIndex === index || cursor === pos ? " sel" : ""}${flash === index ? " flash" : ""}`}
                    onClick={() => { setCursor(pos); onOpen(index); }}>
                  <td className="num bw-rowno">{it.line_no}</td>
                  <td className="desc" title={it.description + (warn ? `\n⚠ ${warn}` : "")}>{it.description}</td>
                  <td className="bw-hs">{it.hs_code || "—"}</td>
                  <td className="num">{it.quantity ?? "—"}</td>
                  <td className="num">{it.unclassified ? "—" : fmtUSD(it.cif_value_usd)}</td>
                  <td className="num">{it.unclassified ? "—" : fmtPct(it.duty_rate)}</td>
                  <td className="num" style={{ fontWeight: 600 }}>{it.unclassified ? "—" : fmtUSD(it.total_duty_usd)}</td>
                  <td><Controls it={it} /></td>
                  <td><Conf v={it.confidence} approved={it._hs_approved} /></td>
                  <td><span className={`bw-st ${st.k}`}><span className="bw-dot" />{st.label}</span></td>
                </tr>
              );
            })}
            {end < view.length && <tr style={{ height: (view.length - end) * ROW_H }}><td colSpan={COLS.length} style={{ padding: 0, border: 0 }} /></tr>}
          </tbody>
        </table>
        {!view.length && <div className="bw-empty">No lines match this filter.</div>}
      </div>

      <MobileCards view={view} onOpen={onOpen} />
      <div className="mini" style={{ padding: "10px 18px", borderTop: "1px solid var(--line2)", display: "flex", gap: 12, flexWrap: "wrap" }}>
        <span>{view.length.toLocaleString()} of {lines.length.toLocaleString()} lines</span>
        <span className="bw-hide-s">↑ ↓ to move · Enter to open · click a heading to sort</span>
      </div>
    </div>
  );
}

function MobileCards({ view, onOpen }) {
  const [n, setN] = useState(40);
  useEffect(() => setN(40), [view]);
  return (
    <div className="bw-mcards">
      {view.slice(0, n).map(({ it, index }) => {
        const st = lineStatus(it);
        return (
          <button key={index} className="bw-mcard" onClick={() => onOpen(index)}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span className="bw-rowno">#{it.line_no}</span>
              <span className={`bw-st ${st.k}`}><span className="bw-dot" />{st.label}</span>
            </div>
            <div style={{ fontWeight: 600, margin: "4px 0", fontSize: 13.5 }}>{it.description}</div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 12.5, color: "var(--ink2)" }}>
              <span className="bw-hs">{it.hs_code || "—"}</span>
              <span>CIF {it.unclassified ? "—" : fmtUSD(it.cif_value_usd)}</span>
              <span>Taxes {it.unclassified ? "—" : fmtUSD(it.total_duty_usd)}</span>
              <Controls it={it} />
            </div>
          </button>
        );
      })}
      {view.length > n && <button className="bw-ghost" style={{ width: "100%", justifyContent: "center", marginTop: 10 }} onClick={() => setN(x => x + 60)}>Show more ({(view.length - n).toLocaleString()} left)</button>}
    </div>
  );
}

/* ── Line detail drawer ───────────────────────────────────────────────── */
export function LineDrawer({ item, index, total, tariffMeta, onClose, onReview, onStep }) {
  const open = !!item;
  useEffect(() => {
    if (!open) return;
    const k = e => { if (e.key === "Escape") onClose(); else if (e.key === "ArrowDown" && e.altKey) onStep(1); else if (e.key === "ArrowUp" && e.altKey) onStep(-1); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [open, onClose, onStep]);
  const it = item || {};
  const st = item ? lineStatus(it) : null;
  const src = it.duty_source || null;
  const money = (label, v, show = true) => show ? <><dt>{label}</dt><dd>{fmtUSD(v)}</dd></> : null;
  const warnings = [...(it.duty_warnings || []), ...(it.control_warnings || [])];
  return (
    <>
      <div className={`bw-scrim${open ? " on" : ""}`} onClick={onClose} />
      <aside className={`bw-drawer${open ? " on" : ""}`} aria-hidden={!open} role="dialog" aria-label="Line details">
        {item && (
          <>
            <div className="bw-dr-h">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="mini">Line {it.line_no} · {index + 1} of {total}</div>
                <div style={{ fontFamily: "var(--display)", fontWeight: 600, fontSize: 16, marginTop: 2 }}>{it.description}</div>
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="bw-hs" style={{ fontSize: 14 }}>{it.hs_code || "—"}</span>
                  <span className={`bw-st ${st.k}`}><span className="bw-dot" />{st.label}</span>
                  {it.confidence != null && <Conf v={it.confidence} />}
                </div>
              </div>
              <button className="bw-ghost sm" onClick={onClose} aria-label="Close">✕</button>
            </div>
            <div className="bw-dr-b">
              {warnings.length > 0 && (
                <div className="bw-box amber"><h6>Check before registering</h6>
                  {warnings.map((w, i) => <div key={i} style={{ marginTop: i ? 4 : 0 }}>⚠ {w}</div>)}
                </div>
              )}
              {warnings.length === 0 && it.review_required && (
                <div className="bw-box amber"><h6>Flagged for review</h6>
                  {it.classification_reasoning || "The engine could not settle this classification on its own — confirm the code."}
                  {it.confidence != null && <div className="mini" style={{ marginTop: 4 }}>Classifier confidence {it.confidence}%.</div>}
                </div>
              )}
              {it.hs_description && <div className="bw-box"><h6>Tariff heading</h6>{it.hs_description}</div>}

              <div className="bw-box"><h6>Duty rate &amp; source</h6>
                <dl className="bw-kv" style={{ marginBottom: 0 }}>
                  <dt>Duty rate</dt><dd>{it.unclassified ? "—" : fmtPct(it.duty_rate)}{it.duty_basis?.expr ? <span className="mini"> · printed “{it.duty_basis.expr}”</span> : null}</dd>
                  <dt>Source</dt><dd>{src?.instrument ? <>{src.instrument}{src.page ? `, p. ${src.page}` : ""}</> : <span style={{ color: "var(--amber)" }}>Not from the tariff book{src?.rateSource ? ` (${src.rateSource})` : ""}</span>}</dd>
                  {tariffMeta?.as_of && <><dt>Tariff book as of</dt><dd>{tariffMeta.as_of}{tariffMeta.instruments?.length ? <span className="mini"> · {tariffMeta.instruments.join(", ")}</span> : null}</dd></>}
                  {src?.needsReview && <><dt>Rate status</dt><dd style={{ color: "var(--amber)" }}>{src.reviewReason || "Needs checking against the printed tariff"}</dd></>}
                  {it.alternative_applied && <><dt>Alternative rate</dt><dd>{it.alternative_applied === "specific" ? "Specific amount applied (higher)" : "Ad valorem applied (higher)"}</dd></>}
                </dl>
              </div>

              {!it.unclassified && (
                <div className="bw-box"><h6>Values (from the engine)</h6>
                  <dl className="bw-kv" style={{ marginBottom: 0 }}>
                    {money("FOB", it.fob_value_usd)}
                    {money("CIF / VDP", it.cif_value_usd)}
                    {money("Customs duty", it.customs_duty_usd)}
                    {money("Excise", it.excise_usd, Number(it.excise_usd) > 0)}
                    {money("Surtax", it.surtax_usd, Number(it.surtax_usd) > 0)}
                    {money("VAT base", it.vat_base_usd)}
                    {money("VAT", it.vat_usd)}
                    {money("Vehicle surcharge", it.vehicle_surcharge_usd, Number(it.vehicle_surcharge_usd) > 0)}
                    {money("Presumptive tax", it.presumptive_tax_usd, Number(it.presumptive_tax_usd) > 0)}
                    <dt style={{ fontWeight: 600, color: "var(--ink)" }}>Line total</dt><dd style={{ fontWeight: 700 }}>{fmtUSD(it.total_duty_usd)}</dd>
                  </dl>
                </div>
              )}

              <div className="bw-box"><h6>Controls</h6>
                <dl className="bw-kv" style={{ marginBottom: 0 }}>
                  <dt>CBCA</dt><dd>{isCbca(it) ? "Required (SI 35/2024)" : "Not required"}</dd>
                  <dt>Import licence</dt><dd>{it.import_licence_required ? "Required" : it.import_licence_likely ? "Likely — check" : "Not required"}{it.licence_basis?.source ? <span className="mini"> · {it.licence_basis.source}{it.licence_basis.page ? `, p. ${it.licence_basis.page}` : ""}{it.licence_basis.authority ? ` · ${it.licence_basis.authority}` : ""}</span> : null}</dd>
                  {(it.other_permits || []).length > 0 && <><dt>Other permits</dt><dd>{it.other_permits.map((o, i) => <div key={i}>{o.authority} ({o.source})</div>)}</dd></>}
                  {(it.prohibitions || []).length > 0 && <><dt>Prohibitions</dt><dd>{it.prohibitions.map((p, i) => <div key={i}>{p.basis}: {p.detail}</div>)}</dd></>}
                  {(it.possible_suspensions || []).length > 0 && <><dt>Possible relief</dt><dd>{it.possible_suspensions.map((x, i) => <div key={i}>{x.id} ({x.basis}){x.effective_rate_pct != null ? ` at ${x.effective_rate_pct}%` : ""} — not applied</div>)}</dd></>}
                </dl>
              </div>

              {((it.classification_reasons || []).length > 0 || it.classification_reasoning || it.ai_reasoning || (it.alternatives || []).length > 0) && (
                <div className="bw-box violet"><h6>Why this code</h6>
                  {it.classification_reasoning && <div>{it.classification_reasoning}</div>}
                  {(it.classification_reasons || []).map((r, i) => <div key={i} className="mini" style={{ marginTop: 3 }}>• {typeof r === "string" ? r : r.text || r.reason || JSON.stringify(r)}</div>)}
                  {it.ai_reasoning && <div className="mini" style={{ marginTop: 6 }}>AI note{it.ai_source ? ` (${it.ai_source})` : ""}: {it.ai_reasoning}</div>}
                  {(it.alternatives || []).length > 0 && (
                    <div style={{ marginTop: 8 }}>
                      <div className="mini" style={{ fontWeight: 600 }}>Other candidate codes</div>
                      {it.alternatives.slice(0, 5).map((a, i) => (
                        <div key={i} className="mini" style={{ marginTop: 2 }}>
                          <span className="bw-hs">{a.hs_code || a.code || a.hs || "—"}</span> {a.description || a.desc || ""}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {it._hs_approved && <div className="bw-box teal"><h6>Approved</h6>HS {it.approved_hs || it.hs_code} approved{it.original_ai_hs && it.original_ai_hs !== it.hs_code ? ` (engine suggested ${it.original_ai_hs})` : ""}.</div>}
            </div>
            <div className="bw-dr-f">
              <button className="bw-ghost sm" onClick={() => onStep(-1)} disabled={index <= 0} title="Previous line (Alt+↑)">↑ Prev</button>
              <button className="bw-ghost sm" onClick={() => onStep(1)} disabled={index >= total - 1} title="Next line (Alt+↓)">↓ Next</button>
              <div style={{ flex: 1 }} />
              <button className="bw-primary" style={{ padding: "8px 14px" }} onClick={onReview}>Review classification</button>
            </div>
          </>
        )}
      </aside>
    </>
  );
}
