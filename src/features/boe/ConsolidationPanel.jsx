/* "Combine lines with the same tariff code" — shown with the ASYCUDA XML download.
   Shows how many invoice lines become how many ASYCUDA items, which lines were combined, which were
   kept on their own and why, and offers the schedule (CSV) to keep with the declaration.
   Logic: ./consolidate.js (amounts are summed, never recalculated; totals are unchanged). */
import { useMemo, useState } from "react";
import { consolidateLines, consolidationScheduleCsv } from "./consolidate.js";

const usd = v => `US$${(Number(v) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function ConsolidationPanel({ lines, origin, combine, onToggle, dark = false }) {
  const T = dark
    ? { ink: "#f8fafc", sub: "#94a3b8", line: "#1e293b", link: "#a78bfa", amber: "#fbbf24" }
    : { ink: "var(--ink, #15122B)", sub: "var(--sub, #64748B)", line: "var(--line2, #EEE)", link: "#6A45F5", amber: T.amber };
  const [open, setOpen] = useState(false);
  const r = useMemo(() => consolidateLines(lines || [], { origin }), [lines, origin]);
  const s = r.stats;
  const itemCount = combine ? s.items : s.invoice_lines;
  const merged = r.items.filter(i => i.merged);
  const flaggedSeparate = r.separate.filter((x, i, a) => a.findIndex(y => y.reason === x.reason) === i);

  const downloadSchedule = () => {
    const blob = new Blob(["﻿" + consolidationScheduleCsv(lines, r)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `asycuda-items-schedule-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div style={{ marginBottom: 4 }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: T.ink }}>
        {itemCount.toLocaleString()} ASYCUDA item{itemCount === 1 ? "" : "s"}
        {combine && s.lines_combined > 0 && <span style={{ fontWeight: 500, color: T.sub }}> from {s.invoice_lines.toLocaleString()} invoice lines</span>}
      </div>
      <label style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 8, fontSize: 13, cursor: "pointer", lineHeight: 1.45 }}>
        <input type="checkbox" checked={combine} onChange={e => onToggle(e.target.checked)} style={{ marginTop: 2, accentColor: "#6A45F5" }} />
        <span>Combine lines with the same tariff code
          <span style={{ display: "block", color: T.sub, fontSize: 12 }}>
            Same code, same rates and same licence status only. Duty and taxes stay exactly the same.
          </span>
        </span>
      </label>
      {combine && s.over_limit && (
        <div style={{ marginTop: 8, fontSize: 12.5, color: T.amber }}>
          Still {s.items} items — more than ASYCUDA's usual 99. You may need to split this into more than one declaration.
        </div>
      )}
      {!combine && s.invoice_lines > 99 && (
        <div style={{ marginTop: 8, fontSize: 12.5, color: T.amber }}>
          {s.invoice_lines} items is more than ASYCUDA's usual 99 — combining would make it {s.items}.
        </div>
      )}
      {combine && s.totals_match === false && (
        <div style={{ marginTop: 8, fontSize: 12.5, color: "#DC2626" }}>Totals check failed — download with combining turned off and report this.</div>
      )}
      {(merged.length > 0 || r.separate.length > 0) && (
        <div style={{ marginTop: 8, display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12.5 }}>
          <button type="button" onClick={() => setOpen(o => !o)} style={{ background: "none", border: "none", padding: 0, color: T.link, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", fontSize: 12.5 }}>
            {open ? "Hide" : "Which lines were combined?"}
          </button>
          <button type="button" onClick={downloadSchedule} style={{ background: "none", border: "none", padding: 0, color: T.link, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", fontSize: 12.5 }}>
            ↓ Schedule (CSV)
          </button>
        </div>
      )}
      {open && (
        <div style={{ marginTop: 8, fontSize: 12.5, lineHeight: 1.55, maxHeight: 260, overflow: "auto", borderTop: `1px solid ${T.line}`, paddingTop: 8 }}>
          {merged.length === 0 && <div style={{ color: T.sub }}>No lines share a tariff code and treatment, so nothing was combined.</div>}
          {merged.map(m => (
            <div key={m.item_no} style={{ marginBottom: 8 }}>
              <b>Item {m.item_no}</b> · {m.hs_code} · {m.source_lines.length} lines ({m.source_lines.join(", ")}) · CIF {usd(m.cif_value_usd)}
              <div style={{ color: T.sub }}>{m.source_descriptions.join(" · ")}</div>
            </div>
          ))}
          {flaggedSeparate.length > 0 && (
            <div style={{ marginTop: 6 }}>
              <b>Kept as their own item:</b>
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {flaggedSeparate.map(x => <li key={x.reason}>{x.reason} — line{r.separate.filter(y => y.reason === x.reason).length > 1 ? "s" : ""} {r.separate.filter(y => y.reason === x.reason).map(y => y.line_no).join(", ")}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
