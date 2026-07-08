import React from "react";

/**
 * Rich progress indicator for large invoice processing.
 *
 * progress shape:
 *   null | {
 *     step: 'classify'|'queue'|'ai'|'done',
 *     text: string,
 *     pct: number (0-100),
 *     chunk?: number,
 *     totalChunks?: number,
 *     retries?: number,
 *     detail?: string,
 *   }
 *
 * queuedJob shape:
 *   null | { jobId, status, total, processed }
 */
export default function ProcessingProgress({ progress, queuedJob }) {
  if (!progress && !queuedJob) return null;

  return (
    <div style={{ width: "100%", maxWidth: 440 }}>

      {progress && (
        <>
          <div style={{
            fontSize: 11, fontWeight: 600, color: "#eab308",
            marginBottom: 6, fontFamily: "monospace", letterSpacing: ".02em",
          }}>
            {progress.text || "Processing…"}
          </div>

          {progress.pct != null && (
            <div style={{
              width: "100%", background: "rgba(30,45,71,.9)", borderRadius: 4,
              height: 5, overflow: "hidden", marginBottom: 8,
            }}>
              <div style={{
                height: "100%",
                width: `${Math.min(100, Math.max(0, progress.pct))}%`,
                background: "linear-gradient(90deg,#eab308,#ca8a04)",
                transition: "width .4s ease",
                borderRadius: 4,
              }} />
            </div>
          )}

          {progress.chunk != null && progress.totalChunks != null && (
            <div style={{
              fontSize: 10, color: "#64748b", marginBottom: 4, fontFamily: "monospace",
            }}>
              Batch {progress.chunk}/{progress.totalChunks}
              {progress.pct != null && ` — ${Math.round(progress.pct)}%`}
              {progress.retries > 0 && (
                <span style={{ color: "#f59e0b", marginLeft: 8 }}>
                  ↺ {progress.retries} {progress.retries === 1 ? "retry" : "retries"}
                </span>
              )}
            </div>
          )}

          {progress.detail && (
            <div style={{ fontSize: 10, color: "#475569", fontFamily: "monospace" }}>
              {progress.detail}
            </div>
          )}
        </>
      )}

      {queuedJob && (
        <div style={{
          marginTop: progress ? 12 : 0,
          background: "rgba(59,130,246,.07)",
          border: "1px solid rgba(59,130,246,.2)",
          borderRadius: 8,
          padding: "10px 14px",
        }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: "#3b82f6", marginBottom: 4 }}>
            ⏳ Large invoice queued
          </div>
          <div style={{ fontSize: 10, color: "#64748b", fontFamily: "monospace" }}>
            Job: {queuedJob.jobId}
          </div>
          <div style={{ fontSize: 10, color: "#94a3b8", marginTop: 4 }}>
            {queuedJob.status}
            {queuedJob.total > 0 &&
              ` — ${queuedJob.processed || 0} / ${queuedJob.total} items`}
          </div>
          {queuedJob.status !== 'done' && queuedJob.status !== 'partial' && (
            <div style={{ fontSize: 10, color: "#475569", marginTop: 6 }}>
              You can close this window — results save automatically.
            </div>
          )}
        </div>
      )}

    </div>
  );
}
