# SPRINT 3 CUSTOMS AUDIT
## Lunarae Customs Intelligence Platform — Forensic Architecture Audit

**Audit Date:** 2026-08-24  
**Auditor:** Claude Code (forensic read-only)  
**Engine Version audited:** 4.0.0 (`customsDecisionEngine.js`)  
**Codebase branch:** main

---

## 1. EXECUTIVE SUMMARY

The Lunarae Customs Intelligence platform has a substantially more capable foundation than its current UI implies, but it suffers from four critical architectural gaps:

1. **No AI customs classifier exists.** The system is marketed as "AI customs intelligence," but HS code classification is 100% static (keyword stemming + synonym matching). OpenRouter is used only for invoice row extraction and a Q&A assistant, not for HS classification. This must be addressed in Sprint 3.

2. **Dual engine duplication.** Two entirely separate customs engines exist side-by-side: `server/customs/` (primary, 6,731 + 68 records, v4.0.0) and `server/customs-engine/` (legacy, 68 records only). They share no code, overlap in function, and mount at overlapping API paths. The legacy engine must be formally deprecated.

3. **Broken invoice-to-worksheet chain.** The invoice processing pipeline produces fully classified line items (HS code, duty, VAT, surtax, CBCA, licence) but there is no automated route from these results into a Worksheet. The user must manually re-enter or trigger a BOE save first. This is the single most important missing connection.

4. **Classifier accuracy is low.** Tested on 17 BOE items from training BOEs: Top-1 accuracy = 41.2%, mean confidence = 62.6%. Only 0 of those 17 items would reach the 90% `needsAI=false` threshold set in `hybridClassifier.js`. Every invoice item effectively gets marked `needsAI=true`, but no AI is called in that path.

The rest of the architecture (review workflow, tariff calculation, CBCA/licence engines, worksheet schema, Excel exporter, RBZ exchange rates) is well-built and ready for Sprint 3 work. The target AI-FIRST architecture requires grafting one new module onto existing plumbing, not rebuilding anything.

---

## 2. EXISTING CUSTOMS ARCHITECTURE

### 2.1 Primary Engine (`server/customs/`)

The production customs intelligence system. Mounted at startup.

| Module | Path | Purpose |
|--------|------|---------|
| hybridClassifier | `server/processing/hybridClassifier.js` | Orchestrator: Cache → Decision Engine. Marks items `needsAI=true` when confidence < 90. |
| customsDecisionEngine | `server/customs/customsDecisionEngine.js` | Single entry point. Calls classifier → reviewWorkflow → 5 sync engines. Version 4.0.0. |
| classifier | `server/customs/classifier.js` | Static corpus scorer: 6,731 + 68 records. Token stemming, synonyms, bigram fallback. |
| reviewWorkflow | `server/customs/review/reviewWorkflow.js` | Learning layer: Dice similarity on approved reviews, DB persistence, tier routing. |
| reviewStore | `server/customs/review/reviewStore.js` | MySQL CRUD for `classification_reviews`. approve/reject/getAll. |
| reviewRoutes | `server/customs/review/reviewRoutes.js` | `/api/customs/review/` — pending, approve, reject, stats, classify. |
| tariffEngine | `server/customs/tariffEngine.js` | Duty/VAT/excise/surtax rates from dual JSON sources. Normalises decimal vs. integer rates. |
| licenceEngine | `server/customs/licenceEngine.js` | Import/export licence requirements. SI 122/2017, SI 59/2026 priority. |
| cbcaEngine | `server/customs/cbcaEngine.js` | CBCA trigger: SI 35/2024. threshold USD 1,000 FOB. cbcaAlways vs threshold. |
| surtaxEngine | `server/customs/surtaxEngine.js` | SI 50A/2025 surtax by chapter (Ch. 2, 50-64, 85). |
| validationEngine | `server/customs/validationEngine.js` | Completeness warnings. Never guesses. Checks format, schedule, duty, VAT, authority. |
| evaluateRoutes | `server/customs/evaluateRoutes.js` | `POST /api/customs/evaluate` — single description → full decision output. |
| classificationCache | `server/processing/classificationCache.js` | L1 (in-process Map, 5,000 cap) + L2 (MySQL `classification_cache`). SHA-256 keyed. |
| jobQueue | `server/processing/jobQueue.js` | Async job tracking for large invoice batches. `processing_jobs` table. |
| processingRoutes | `server/processing/processingRoutes.js` | `POST /api/process/classify-items` — chunk of 50 items → classified line_items with CIF/duty/VAT/surtax. |

### 2.2 Legacy Engine (`server/customs-engine/`)

An older, separate system with 68 tariff records. Still mounted and receives API traffic.

| Module | Purpose | Status |
|--------|---------|--------|
| `services/customsEngine.js` | `evaluateImport()` — full duty calculation. SADC/COMESA resolution. Vehicle age check. | Retain logic, DEPRECATE as separate API |
| `services/tariffService.js` | Exact + prefix match on 68 records. `searchByDescription()` | Superseded by primary classifier |
| `services/licenceService.js` | Licence lookup from `licenceRules.json` | Superseded by licenceEngine.js |
| `services/cbcaService.js` | CBCA lookup from `cbcaRules.json` | Superseded by cbcaEngine.js |
| `services/surtaxService.js` | Surtax from tariffCodes.json | Superseded by surtaxEngine.js |
| `services/exciseService.js` | Excise from tariffCodes.json | Not replicated in primary engine — partial gap |
| `services/restrictionsService.js` | Prohibited/restricted goods. Vehicle age SI 157/2024. | UNIQUE — vehicle age check not in primary engine |
| `services/validationService.js` | Duplicate of validationEngine.js | Superseded |
| `routes/customs.js` | All legacy API routes mounted at `/api/customs/*` | Duplicate of primary evaluate endpoint |
| `database/tariffCodes.json` | 68 enriched records used as priority layer by primary classifier | KEEP — imported by primary engines |
| `database/cbcaRules.json` etc. | Static JSON rule files | KEEP as reference, may be superseded by DB tables |

### 2.3 Invoice Intelligence (`server/invoice/`)

Complete Phase 2 pipeline. Standalone from customs classification.

| Module | Purpose |
|--------|---------|
| `extractor.js` | Multi-format extraction: Excel, CSV, DOCX, PDF (coordinate), OCR (Tesseract, optional), XML, ZIP |
| `orchestrator.js` | Selects best deterministic parser by confidence. Priority: Excel > CSV > structured PDF > OCR > numbered > space > pipe. |
| `parsers/aiParser.js` | OpenRouter `openrouter/auto` fallback for invoice ROW extraction (not HS classification). |
| `layoutDetector.js` | Detects invoice layout type |
| `documentDetector.js` | Classifies document type |
| `normalizer.js` | Universal schema output |
| `rowValidator.js` | Per-row validation |
| `repairEngine.js` | Repair suggestions |
| `readinessScore.js` | Readiness score (0-100) |
| `supplierLearning.js` | Supplier profile learning |
| `crossDocumentCompare.js` | Multi-document comparison |
| `securityValidator.js` | Upload security checks |
| `uploadTimeline.js` | Per-upload event timeline |
| `analyticsEngine.js` | Aggregate analytics |
| `invoiceRoutes.js` | All `/api/invoice/*` routes |

### 2.4 Intelligence Layer (`server/customs/intelligence/`)

DB-driven rule management and AI knowledge assistant.

| Route | Purpose |
|-------|---------|
| `/api/customs/intelligence/health` | System health check |
| `/api/customs/intelligence/learning` | `learned_classifications` CRUD |
| `/api/customs/intelligence/si` | Statutory instruments CRUD |
| `/api/customs/intelligence/tariff` | `tariff_rules` CRUD (DB-driven rate overrides) |
| `/api/customs/intelligence/licences` | `licence_rules` CRUD |
| `/api/customs/intelligence/cbca` | `cbca_rules` CRUD |
| `/api/customs/intelligence/knowledge` | `knowledge_documents` + `knowledge_chunks` upload/manage |
| `/api/customs/intelligence/audit` | Training audit routes |
| `/api/customs/intelligence/timeline` | `knowledge_timeline` events |
| `/api/customs/intelligence/assistant` | OpenRouter Q&A backed by knowledge_chunks full-text search |

### 2.5 Financial Intelligence (`server/intelligence/rbz/`)

Live RBZ exchange rate service. Scheduled sync. Stores in `exchange_rates` table. Used for ZWG conversion in worksheets.

### 2.6 Shadow Analytics (`server/customs/shadow/`)

Runs the primary decision engine against every BOE in the background. Stores comparison results in `shadow_comparisons`. Used for accuracy monitoring. Does not affect live workflow.

---

## 3. CURRENT END-TO-END WORKFLOW

### Verified Code Flow: Invoice Upload → Customs Classification → Worksheet

```
STEP 1 — DOCUMENT UPLOAD
  LunaraeBOE.jsx
    → POST /api/invoice/extract  (or /api/invoice/ingest for full Phase 2 pipeline)
    → server/invoice/extractor.js → extractFromFile()
      • Excel: xlsx.readFile()
      • CSV: parseCSVText()
      • PDF: pdfCoordinateExtractor.js (coordinate-based)
      • DOCX: mammoth
      • Image: Tesseract.js (optional, not installed by default)
      • XML: strip tags → plain text
    → Returns: { text, tables, method, confidence, warnings }

STEP 2 — PRODUCT ROW EXTRACTION
  LunaraeBOE.jsx
    → POST /api/invoice/parse
    → server/invoice/parsers.js → parseInvoiceWithAI()
    → server/invoice/orchestrator.js → orchestrate()
      • Runs: tableParser, numberedParser, pipeParser, tabParser, excelParser, fallbackParser
      • Selects best result by parseConfidence
      • Falls back to aiParser.js (OpenRouter `openrouter/auto`) only if all parsers yield 0 rows
    → Returns: { rows: [{description, quantity, unit_price, total_value, hs_code}], currency, invoiceTotal }

STEP 3 — CUSTOMS CLASSIFICATION (STATIC ENGINE, NO AI)
  LunaraeBOE.jsx
    → POST /api/process/classify-items  { items: [{desc, qty, value, hs}] }
    → server/processing/processingRoutes.js → classifyChunk(items, 10)
    → server/processing/hybridClassifier.js → classifyItem()
      → Check: classificationCache (L1 Map + L2 MySQL)
        → HIT with confidence ≥ 90: return cached result (source='cache')
        → MISS: customsDecisionEngine.evaluate()
          → Step 0: queryLearnedClassification() — exact match in learned_classifications
          → Step 1: reviewWorkflow.reviewClassification()
            → classifier.classify() — STATIC KEYWORD SCORING
              • tokenise → stem → synonym expand
              • score each of 6,731 + 68 corpus records
              • return top-5 by score
            → _findLearned() — Dice similarity ≥ 0.75 on approved_reviews cache
            → _applyLearning() — boost if approved match found
            → Tier routing: ≥95 auto_approved, 80-94 pending_warning, <80 pending_review
            → insertReview() — write to classification_reviews
          → Step 2-6 (synchronous):
            • lookupTariff(hsCode)    — tariffEngine.js
            • lookupLicence(hsCode)   — licenceEngine.js
            • lookupCbca(hsCode)      — cbcaEngine.js
            • lookupSurtax(hsCode)    — surtaxEngine.js
            • validateHsCode(hsCode)  — validationEngine.js
          → Phase 7H DB overrides: queryTariffRuleDB, queryLicenceRulesDB, queryCbcaRuleDB
          → buildReasons() — assemble explanation trail
      → processingRoutes: per-item calculation
          fob = item.value
          cif = fob * (1 + 0.005 + 0.001)   ← hardcoded freight/insurance shares
          duty = cif * duty_rate
          vat = (cif + duty) * vat_rate
          surtax = cif * surtax_rate
      → Returns: line_items[] with hs_code, confidence, duty, VAT, surtax, CBCA, licence
      → Sets: needsAI = (confidence < 90)    ← NO AI IS CALLED when needsAI=true

STEP 4 — REVIEW (PARTIAL)
  LunaraeBOE.jsx → ClassificationReviewModal.jsx
    → POST /api/customs/review/classify  {description}
    → Returns: suggestedHs, confidence, predictions[], status, tier
    → User can select alternative HS from predictions
    → POST /api/customs/review/approve  {id, approvedHs, reviewedBy, notes}
    → *** BREAK: reasons[] from decision engine NOT shown to reviewer ***
    → *** BREAK: approved_hs stored but does NOT flow back to update line_items in session ***

STEP 5 — WORKSHEET (MANUAL, DISCONNECTED)
  Worksheet.jsx
    → POST /api/worksheets  {title, line_items, totals, ...}
    → *** BREAK: No "Save to Worksheet" from classification results in LunaraeBOE.jsx ***
    → Alternative: POST /api/worksheets/from-boe/:boeId
      → reads boe.result_json (array or {line_items:[]} shape)
      → *** BREAK: boe.result_json format is undefined — boes table stores xml_data + result_json
         but the classification pipeline does not write to boes table ***

STEP 6 — TAX CALCULATION
  processingRoutes.js does per-line calculation (duty+VAT+surtax)
  *** BREAK: Excise duty not calculated in processingRoutes (only in legacy customsEngine.js) ***
  *** BREAK: Freight/insurance uses hardcoded defaults (0.005, 0.001) — RBZ rate not auto-applied ***

STEP 7 — EXCEL EXPORT
  GET /api/worksheets/:id/export
    → excelExporter.buildWorkbook(ws)
    → 5 sheets: Worksheet, Cargo Lines, Tax Calculation, Classification, Financial Summary
    → COMPLETE — reads all fields from worksheets.line_items JSON
    → *** GAP: item.hs_description / item.desc_from_kb columns empty because line_items
         from processingRoutes do not include tariff description ***
```

### Where the workflow currently breaks:
1. **BREAK A** — `needsAI=true` items are flagged but no AI classification is triggered (no AI HS classification engine exists)
2. **BREAK B** — Decision engine `reasons[]` not displayed in review UI
3. **BREAK C** — After review approval, updated HS does not propagate back to the active invoice session line items
4. **BREAK D** — No route from classified invoice items directly to worksheet creation (requires manual intermediate step through BOE)
5. **BREAK E** — `boe.result_json` not populated by the processing pipeline
6. **BREAK F** — Excise duty omitted from processingRoutes tax calculation
7. **BREAK G** — `hs_description` field empty in Excel export cargo lines

---

## 4. AI ENGINE FINDINGS

**Finding: No AI customs HS classification engine exists.**

| Question | Answer |
|----------|--------|
| AI provider used | OpenRouter (openrouter/auto) |
| Used for HS classification? | **NO** |
| Used for invoice row extraction? | YES — `parsers/aiParser.js` (fallback only) |
| Used for knowledge Q&A? | YES — `knowledgeAssistantRoutes.js` |
| Used for `/api/claude` proxy? | YES — general BOE LLM proxy |
| Can AI hallucinate HS codes? | **NOT POSSIBLE** — classifier only returns codes from 6,731+68 record corpus |
| How is confidence calculated? | Normalized soft-match score: token stems + synonym boosts / token count |
| Is reasoning stored? | YES — `reasons[]` array assembled by `buildReasons()` in decision engine |
| Are alternatives returned? | YES — top-5 predictions in `all_predictions` JSON column |
| Human review available? | YES — complete approve/reject workflow |
| Override stored? | YES — `approved_hs` in `classification_reviews` |
| System learns from approvals? | YES — `learned_classifications` table + Dice similarity boost in `reviewWorkflow.js` |
| AI HS code reasoning? | **MISSING** — no LLM ever explains why an HS code was chosen |

**The `needsAI` flag in hybridClassifier.js is a placeholder.** It marks items with confidence < 90% (which is virtually all items — mean confidence from accuracy report is 62.6%), but there is NO code anywhere that reads `needsAI=true` and calls OpenRouter or any other LLM for HS classification.

The OpenRouter model used is `openrouter/auto` (automatic model selection) with `temperature: 0`. For invoice extraction, the system prompt instructs extraction of product rows — it does NOT ask for HS classification.

---

## 5. STATIC ENGINE FINDINGS

### Primary Static Classifier (`server/customs/classifier.js`)

| Property | Value |
|----------|-------|
| Dataset | 6,731 records from `data/lunarae_knowledge_base.json` + 68 enriched records from `tariffCodes.json` |
| Total corpus | 6,731 unique HS codes (richCodes deduplicated, priority description used for overlapping 68) |
| Match type | Token stemming + synonym expansion + bigram fallback |
| Synonyms | 75 term mappings (phone, car, chicken, wheat, solar, gold, etc.) |
| Stemming | Simple suffix rules (tion, ing, ies, ves, es, s) |
| Output | Top-5 `{hsCode, description, confidence, chapter}` sorted descending |
| Exact phrase match | Returns 0.97 — highest priority |
| Synonym match | +0.6 per matching synonym stem |
| Bigram fallback | Applied when normalized score < 0.12, capped at 0.20 |

### Accuracy (from `server/customs/testing/reports/accuracy-report.md`, 17 items):

| Metric | Result |
|--------|--------|
| Top-1 accuracy | **41.2%** (7/17) — critically low |
| Top-3 accuracy | 70.6% (12/17) |
| Top-5 accuracy | 82.4% (14/17) |
| Chapter accuracy | 82.4% — chapter-level classification is reasonable |
| Mean confidence | **0.626** (62.6%) — below the 90% `needsAI=false` threshold |
| Min confidence | 0.364 |
| Max confidence | 0.941 |

**Critical implication:** At mean confidence of 62.6%, virtually every item will be flagged `needsAI=true` in hybridClassifier.js. The `CONFIDENCE_THRESHOLD = 90` constant is unachievable by the static engine in most real-world cases. The auto-approve tier (≥95%) will rarely trigger.

### High-confidence errors identified:
- `52081200` classified as `52085900` at confidence 0.941 (cotton plain-weave variants confused)
- `64039110` classified as `64029900` at confidence 0.857 (rubber vs leather sole)
- `30049000` classified as `30029000` at confidence 0.818 (therapeutic vs diagnostic)

### Tariff Engine Accuracy (same test):
- Duty Rate: 100% (16/16)
- VAT Rate: 100% (16/16)
- Surtax: 100% (16/16)
- Excise: 100% (16/16)

**Conclusion:** Once the correct HS code is determined, the rate lookup is perfectly accurate. The entire quality problem is in classification, not rate lookup.

---

## 6. HYBRID CLASSIFIER FINDINGS

`server/processing/hybridClassifier.js` implements:

```
Cache (L1+L2) → customsDecisionEngine → mark needsAI=(confidence<90)
```

**What it does:**
- L1 in-memory Map (5,000 entry LRU) keyed by SHA-256 of normalized description
- L2 MySQL `classification_cache` table fallback
- If cache hit with confidence ≥ 90: return cached, `needsAI=false`
- Otherwise: runs full decision engine
- Caches results with confidence ≥ 60
- Marks all items with confidence < 90 as `needsAI=true`
- Returns full tariff/licence/CBCA/surtax alongside hs_code

**What it does NOT do:**
- Call any AI for HS classification when `needsAI=true`
- Implement any fallback or escalation when static confidence is low
- Connect to any LLM classification model

The `_source` field in processingRoutes output is set to `'ai_pending'` when `needsAI=true`. This is a misnomer — no AI is pending. It is simply a flag that has no downstream handler.

---

## 7. REVIEW WORKFLOW FINDINGS

### Server-side review system: COMPLETE AND FUNCTIONAL

The review system (`reviewStore.js`, `reviewWorkflow.js`, `reviewRoutes.js`) is production-ready.

### Reviewer capabilities — code-verified:

| Capability | Status | Evidence |
|------------|--------|---------|
| See the AI classification (suggested HS) | YES | `ReviewCenter.jsx` renders `item.suggested_hs` |
| See the proposed HS code | YES | Shown in blue box in DetailPanel |
| See confidence | YES | `ConfBadge` renders `item.confidence` |
| See reasoning (why this code?) | **NO** | `reasons[]` from decision engine not in `classification_reviews` table, not passed to UI |
| See alternatives (top-5) | YES | `all_predictions` stored as JSON, rendered as alternatives in DetailPanel |
| Change the HS code | YES | `overrideHs` input field in DetailPanel; any 8-digit code accepted |
| Enter notes | YES | `notes` textarea in DetailPanel |
| Approve | YES | `POST /api/customs/review/approve {id, approvedHs, reviewedBy, notes}` |
| Reject | YES | `POST /api/customs/review/reject {id, reviewedBy, notes}` |
| Decision stored permanently | YES | `reviewStore.approve()` → UPDATE classification_reviews SET status='approved', approved_hs=?, reviewed_by=? |

### What is missing from review workflow:

1. **`reasons[]` not stored or displayed.** The decision engine's `reasons[]` array (plain-English explanation of why a code was suggested, which SI applies, what duty rate, etc.) is computed but never persisted to `classification_reviews` and never shown to the reviewer. This is the single most impactful UX gap.

2. **Approved HS does not propagate back to session.** When a reviewer approves a different HS code in `ClassificationReviewModal.jsx`, the approval is stored in `classification_reviews` but the line_items array in the active LunaraeBOE.jsx session is NOT updated. The user sees the old HS code in their invoice grid.

3. **Review center and invoice workflow are decoupled.** `ReviewCenter.jsx` (standalone admin view) and `ClassificationReviewModal.jsx` (per-item review in BOE) both write to the same `classification_reviews` table but through different entry points. There is no feedback loop from approval back to the invoice session.

4. **`reviewedBy` is free-text string, not user ID.** The `approve()` call in `reviewRoutes.js` takes `reviewedBy` from request body as a string. There is no `req.user.id` enforcement — any string is accepted. This is an audit trail weakness.

---

## 8. CARGO CATEGORY COVERAGE

Analysis based on synonym map in `classifier.js`, corpus size (6,731 records), and tariff engine data:

| Category | Static Coverage | AI Coverage | Dataset Coverage | Gaps |
|----------|----------------|-------------|-----------------|------|
| Hides & skins (Ch. 41) | WEAK — no specific synonyms | NONE | 6,731 record corpus has Ch. 41 entries | No vocabulary terms like "tanning", "rawhide", "pelts" in synonyms |
| Vehicles (Ch. 87) | MODERATE — car/truck/van/automobile/tanker/ev synonyms | NONE | Vehicle age check exists (SI 157/2024) | No year-of-manufacture validation in classification |
| Industrial machinery (Ch. 84) | WEAK — only "engine" synonym | NONE | Ch. 84 is largest tariff chapter, corpus has entries | No "pump", "compressor", "turbine", "conveyor" synonyms |
| Electrical equipment (Ch. 85) | MODERATE — phone/laptop/computer/TV/solar/router/printer | NONE | Surtax covers Ch. 85 at 10% | No "transformer", "switch", "conductor", "generator" synonyms |
| Clothing/textiles (Ch. 50-64) | GOOD — clothing/shirt/shoes/fabric/footwear/fabric | NONE | Full surtax chapter coverage (30%) | Chapter-level is ok but heading-level confused (41.2% top-1) |
| Chemicals (Ch. 28-38) | PARTIAL — chemical/methanol/caustic/DDT | NONE | Limited enriched records | No "polymer", "reagent", "solvent" general synonyms |
| Food (Ch. 01-23) | MODERATE — chicken/beef/wheat/maize/sugar/milk/potato | NONE | Common commodities covered | No "canned", "frozen", "dried", "smoked" modifiers |
| Agricultural products (Ch. 06-15) | MODERATE — fertiliser/seed/maize | NONE | Limited enriched records | No "seedlings", "nursery", "irrigation" coverage |
| Construction materials (Ch. 68-70) | WEAK — steel/iron/scrap but no construction vocabulary | NONE | Ch. 68-70 has corpus entries | No "cement", "brick", "tile", "glass", "aggregate" synonyms |
| General merchandise | WEAK-MODERATE | NONE | Depends entirely on description matching tariff language | Confidence inversely proportional to description specificity |

**Key finding:** AI does not support any category. The claim that "AI supports X category" cannot be made because there is no AI classification engine. Coverage is entirely determined by the static corpus and synonym vocabulary.

---

## 9. WORKSHEET INTEGRATION

### What currently connects classification to worksheet:

**Path A — Via BOE record:**
`POST /api/worksheets/from-boe/:boeId` reads `boe.result_json` from the `boes` table. The `boes` table has a `result_json MEDIUMTEXT` column. The route reads: `JSON.parse(boe.result_json)` expecting `array | {line_items:[]}` shape.

**Problem:** The invoice classification pipeline (`processingRoutes.js`) does NOT write to the `boes` table. The `boes` table is written by `server/routes/boes.js` which handles direct BOE XML import/export, not the invoice ingestion pipeline. The `result_json` is populated when a BOE is submitted with pre-classified items, but the processing pipeline output is never persisted there.

**Path B — Direct worksheet creation:**
`POST /api/worksheets` accepts `line_items` as JSON. A developer could call this directly with the `line_items` array returned by `/api/process/classify-items`.

**Problem:** No frontend UI in `LunaraeBOE.jsx` or `Worksheet.jsx` implements this connection. There is no "Save as Worksheet" button in the classification results view.

### Classification fields available vs. what worksheet uses:

| Field from processingRoutes | Stored in worksheet line_items | Used by excelExporter |
|-----------------------------|-------------------------------|----------------------|
| `hs_code` | If manually passed | YES — Sheet 2, 3, 4 |
| `description` | If manually passed | YES |
| `confidence` | If manually passed | YES — Sheet 2 "AI Confidence (%)" |
| `duty_rate` | If manually passed | YES — Sheet 3 "Duty Rate" |
| `cif_value_usd` | If manually passed | YES |
| `customs_duty_usd` | If manually passed | YES |
| `vat_usd` | If manually passed | YES |
| `surtax_usd` | If manually passed | YES |
| `cbca_required` | If manually passed | YES — Sheet 2 |
| `import_licence_required` | If manually passed | YES — Sheet 2 |
| `review_required` | If manually passed | YES — Sheet 2 |
| `compliance_status` | If manually passed | YES |
| `hs_description` | **NOT in processingRoutes output** | Expected but empty |
| `review_status` (approved/rejected) | **NOT in processingRoutes output** | Not mapped |
| `reasons[]` | **NOT in processingRoutes output** | Not in exporter |

**The classification-to-worksheet chain is broken at the persistence layer.** All the data is computed, but no code writes it to a worksheet automatically.

---

## 10. TAX/DUTY CALCULATION

### What exists (`processingRoutes.js` — sync classification path):

```javascript
fob   = Number(item.value) || 0
cif   = fob * (1 + freightShare + insuranceShare)   // default 0.5% + 0.1% of FOB
duty  = cif * duty_rate
vat   = (cif + duty) * vatRate
surtax = cif * surtaxRate
```

**Context defaults:** `freightShare = 0.005`, `insuranceShare = 0.001` (hardcoded, overridable via `context` body parameter).

### What exists (`server/customs-engine/services/customsEngine.js` — legacy path):

Full calculation including:
- SADC/COMESA trade agreement rate resolution
- Excise duty: `(cif + duty) * exciseRate`
- VAT base: `cif + duty + surtax + excise`
- Vehicle age compliance check (SI 157/2024)

### Gaps:

| Calculation Component | processingRoutes (live) | customsEngine.js (legacy) |
|----------------------|------------------------|--------------------------|
| Customs duty | YES | YES |
| VAT | YES | YES |
| Surtax | YES | YES |
| Excise duty | **MISSING** | YES |
| SADC/COMESA rates | **MISSING** | YES |
| Vehicle age check | **MISSING** | YES |
| RBZ exchange rate (ZWG) | **MISSING** | Not implemented |
| Freight/insurance actual | Hardcoded default | Not implemented |

### What exists for tax storage (worksheet):

The `worksheets` table has columns for: `invoice_value_usd`, `freight_usd`, `insurance_usd`, `cif_value_usd`, `total_duty_usd`, `total_vat_usd`, `total_surtax_usd`, `total_payable_usd`, `total_payable_zwg`, `exchange_rate`. These are populated from the worksheet PUT/POST body — there is no auto-calculation from line_items. The Excel exporter reads them directly.

---

## 11. DATABASE MAPPING

### All customs-related tables:

| Table | Purpose | Key Columns | Used By | Status |
|-------|---------|-------------|---------|--------|
| `classification_reviews` | Per-item review workflow | id, description, suggested_hs, confidence, all_predictions, approved_hs, reviewed_by, status, notes | reviewStore.js, reviewWorkflow.js, ReviewCenter, ClassificationReviewModal | PRODUCTION-READY |
| `classification_cache` | L2 cache (SHA-256 keyed) | desc_hash, hs_code, duty_rate, cbca_required, licence_required, confidence, source, hit_count | classificationCache.js | PRODUCTION-READY |
| `processing_jobs` | Async large-invoice jobs | id, status, total_items, processed_items, result_json, context_json | jobQueue.js, processingRoutes.js | PRODUCTION-READY |
| `learned_classifications` | AI learning memory | description_pattern, hs_code, confidence, status, approval_count | customsDecisionEngine.js (queryLearnedClassification) | ACTIVE |
| `tariff_rules` | DB-driven tariff overrides | hs_code, duty_rate, vat_rate, surtax_rate, cbca_required, licence_required | customsDecisionEngine.js (Phase 7H) | ACTIVE (sparse) |
| `tariff_versions` | Versioned tariff history | tariff_rule_id, version_number, effective_from, duty_rate | Not currently queried | INACTIVE |
| `licence_rules` | DB-driven licence overrides | hs_code, licence_name, issuing_authority, required | customsDecisionEngine.js (queryLicenceRulesDB) | ACTIVE (sparse) |
| `cbca_rules` | DB-driven CBCA overrides | hs_code, cbca_required | customsDecisionEngine.js (queryCbcaRuleDB) | ACTIVE (sparse) |
| `statutory_instruments` | SI document registry | si_number, title, effective_date, status | siRoutes.js | ACTIVE |
| `si_hs_changes` | Per-SI HS code changes | si_id, hs_code, old_duty, new_duty | Not queried in classification | INACTIVE |
| `knowledge_documents` | Uploaded customs documents | title, document_type, file_path, is_current, chunk_count | knowledgeRoutes.js, knowledgeAssistantRoutes.js | ACTIVE |
| `knowledge_chunks` | Text chunks with fulltext index | document_id, chunk_text | knowledgeAssistantRoutes.js | ACTIVE |
| `knowledge_embeddings` | Vector embeddings | Not yet implemented | N/A | PLACEHOLDER |
| `knowledge_timeline` | Intelligence event log | category, event_type, entity_type | timelineRoutes.js | ACTIVE |
| `worksheets` | Customs declaration worksheets | company_id, boe_id, line_items (LONGTEXT JSON), status, all financial summaries | worksheets.js, excelExporter.js, Worksheet.jsx | PRODUCTION-READY |
| `exchange_rates` | RBZ live rates | currency, rate, effective_date | rbzService.js | ACTIVE |
| `boes` | BOE records | importer, exporter, xml_data, result_json, status | routes/boes.js, worksheets.js (from-boe) | ACTIVE |
| `invoice_parse_corrections` | User-corrected invoice rows | filename, original_rows, corrected_rows, supplier_name | invoiceRoutes.js (/corrections) | ACTIVE |
| `system_logs` | Audit trail | level, action, entity, actor_id | logger.js | PRODUCTION-READY |

### Tables referenced but not confirmed created:
- `supplier_profiles` — referenced by `supplierLearning.js` but schema not seen
- `upload_timeline` — referenced by `uploadTimeline.js` but schema not seen
- `shadow_comparisons` — referenced by `shadowStore.js` (initTable creates it)
- `classification_feedback`, `classification_training`, `classification_patterns` — in `installer.js` required list but not in schema.sql
- `system_versions` — required by installer.js

### Orphaned/duplicate tables:
- The legacy `server/customs-engine/database/*.json` files serve as in-memory "tables" for the legacy engine. They are superseded by the MySQL `tariff_rules`, `licence_rules`, `cbca_rules` tables for live data, but the JSON files are still the primary source for the classification engines (tariffCodes.json is imported directly).

---

## 12. DUPLICATE FUNCTIONALITY

| Functionality | Primary (Keep) | Legacy (Deprecate) | Risk of Deprecation |
|--------------|----------------|-------------------|-------------------|
| HS lookup by code | `tariffEngine.js` (6,731+68 records) | `customs-engine/tariffService.js` (68 records) | Routes still active at `/api/customs/lookup/:hsCode` |
| Description search | `classifier.js` | `customs-engine/tariffService.searchByDescription()` | `/api/customs/search?q=` calls legacy |
| Duty calculation | `customsDecisionEngine.evaluate()` + `processingRoutes.js` | `customsEngine.evaluateImport()` | `/api/customs/calculate` calls legacy |
| CBCA check | `cbcaEngine.js` | `customs-engine/cbcaService.js` | `/api/customs/cbca-check` calls legacy |
| Licence check | `licenceEngine.js` | `customs-engine/licenceService.js` | `/api/customs/licence-check` calls legacy |
| Surtax | `surtaxEngine.js` | `customs-engine/surtaxService.js` | `/api/customs/surtax/:hsCode` calls legacy |
| Validation | `validationEngine.js` | `customs-engine/validationService.js` | No live route for legacy |
| Extraction route | `/api/extract` (server/index.js, old) | `/api/invoice/extract` (invoiceRoutes.js, Phase 2) | Both mounted and active |

**Note on the legacy extract route:** `server/index.js` has a legacy `/api/extract` endpoint (PDF/DOCX/TXT/CSV only, no Excel, no OCR, simpler). `invoiceRoutes.js` has `/api/invoice/extract` with the full Phase 2 pipeline. Both are active. The legacy one should be deprecated.

---

## 13. MISSING FUNCTIONALITY

### Critical Missing (Sprint 3 must build):

| # | Missing Feature | Impact | Where to Build |
|---|----------------|--------|----------------|
| 1 | **AI HS classification engine** | Core product claim not delivered | New module: `server/processing/aiClassifier.js` called when `needsAI=true` |
| 2 | **Invoice-to-worksheet auto-save** | Users cannot persist classified results without manual steps | New route or LunaraeBOE.jsx button → POST /api/worksheets |
| 3 | **`reasons[]` in review UI** | Reviewers cannot see WHY a code was suggested | Store `reasons[]` in `classification_reviews` and surface in DetailPanel |
| 4 | **Approved HS propagation to session** | Approvals have no effect on live invoice grid | ReviewWorkflow event bus or callback in LunaraeBOE.jsx |

### Important Missing (Sprint 3 should build):

| # | Missing Feature | Impact | Where to Build |
|---|----------------|--------|----------------|
| 5 | Excise duty in processingRoutes | Alcohol/tobacco/fuel excise not calculated in live path | processingRoutes.js — add `cl.tariff?.excise?.applicable` branch |
| 6 | SADC/COMESA rate resolution in live path | All imports use general rate | processingRoutes.js — accept `country` in context, resolve trade agreement |
| 7 | Vehicle age compliance in live path | SI 157/2024 not enforced during invoice processing | hybridClassifier.js or processingRoutes — add year_of_manufacture handling |
| 8 | `hs_description` in line_items | Cargo Lines sheet column is always empty | processingRoutes.js — include `engineResult.classification.predictions[0].description` |
| 9 | `reviewedBy` as user ID | Audit trail weakness — any string accepted | reviewRoutes.js — use `req.user.id` from middleware |
| 10 | RBZ rate auto-applied to worksheet | Manual ZWG conversion | worksheets.js — on approve/export, auto-fetch `exchange_rates` latest |
| 11 | `si_hs_changes` queried in classification | SI changes not reflected in duty rates | customsDecisionEngine.js — query on hsCode to override duty_rate |

### Nice-to-have (Future):

| Feature | Notes |
|---------|-------|
| `knowledge_embeddings` (vector search) | Table exists, no code uses it |
| Semantic similarity for learning | Currently Dice coefficient — could be replaced with embedding similarity |
| Batch AI classification in background | jobQueue infrastructure exists |
| BOE XML generation connected to worksheet | BOE XML exists in `routes/boes.js` but disconnected |
| Real-time review status updates | WebSocket or SSE push when reviewer approves |

---

## 14. PRODUCTION RISKS

| Risk | Severity | Description |
|------|----------|-------------|
| Top-1 classifier accuracy = 41.2% | CRITICAL | More than half of all primary HS suggestions are wrong. Without AI augmentation, customs clerks must manually verify every single item. |
| `needsAI=true` has no handler | CRITICAL | Every item with low confidence is flagged for AI but no AI call is made. The system silently returns a wrong answer with no escalation. |
| `reviewedBy` is unvalidated free text | HIGH | Any string can be submitted as reviewer name. No user authentication enforced on review decisions. |
| `reasons[]` not persisted | HIGH | If `classification_reviews` is queried later, there is no explanation of why a code was selected — only the code and confidence are stored. |
| Legacy engine routes active alongside primary | MEDIUM | `/api/customs/calculate`, `/api/customs/search` etc. use the 68-record legacy engine. Users hitting these endpoints get worse results than `/api/customs/evaluate`. |
| Freight/insurance hardcoded | MEDIUM | CIF calculation uses 0.5% freight + 0.1% insurance regardless of actual transport mode or distance. |
| Exchange rate not auto-applied | MEDIUM | Worksheets can have empty `total_payable_zwg` if user does not manually set exchange_rate. |
| `openrouter/auto` model selection | LOW | The AI model is auto-selected by OpenRouter. This could change without notice. For production, pin a specific model. |
| Tesseract.js optional | LOW | Image-based invoices will fail silently with warning "not installed" — no error surfaced to user. |

---

## 15. RECOMMENDED FILES TO MODIFY (Sprint 3)

| File | Modification |
|------|-------------|
| `server/processing/hybridClassifier.js` | Add AI classification call when `needsAI=true`. Add `country`, `year_of_manufacture` passthrough. |
| `server/processing/processingRoutes.js` | Add excise duty, SADC/COMESA resolution, `hs_description` to line_items, accept `country` in context. |
| `server/customs/review/reviewStore.js` | Add `reasons TEXT` column to `classification_reviews`. Persist `reasons[]` in insertReview(). |
| `server/customs/review/reviewRoutes.js` | Enforce `req.user.id` as `reviewedBy` instead of free-text body field. |
| `server/routes/worksheets.js` | Add route to auto-create worksheet from processing result (POST /api/worksheets/from-classification). |
| `src/components/review/ReviewCenter.jsx` | Display `reasons[]` field in DetailPanel for reviewers. |
| `src/pages/LunaraeBOE.jsx` | Add "Save to Worksheet" action after classification. Handle approval callback to update line_items. |

---

## 16. FILES THAT MUST NOT BE MODIFIED

| File | Reason |
|------|--------|
| `server/customs/customsDecisionEngine.js` | Production engine v4.0.0. Any change must be additive only. |
| `server/customs/review/reviewWorkflow.js` | Core learning logic. Adding `reasons` persistence is safe additive change. |
| `server/invoice/extractor.js` | Complete Phase 2 pipeline. Do not touch. |
| `server/invoice/invoiceRoutes.js` | Phase 2 complete. Backward-compatible extensions only. |
| `server/middleware/auth.js` | Sprint 2.1 hardened. Do not modify. |
| `server/middleware/rateLimiter.js` | Sprint 2.1 hardened. Do not modify. |
| `server/payments/` (all files) | Sprint 2.1 audited. |
| `server/schema.sql` | Core schema. Additions via migrations only (003_*.sql). |
| `server/customs/intelligence/installer.js` | Manages all intelligence table creation. Use `install.sql` / `migration_v2.sql` for additions. |
| `data/lunarae_knowledge_base.json` | Source of truth for 6,731 tariff records. Any updates must go through the intelligence tariff management UI. |
| `server/customs-engine/database/tariffCodes.json` | Priority 68-record enriched dataset. Modifications require re-testing classifier accuracy. |

---

## 17. FILES TO DEPRECATE

| File | Reason | Migration Path |
|------|--------|----------------|
| `server/customs-engine/services/customsEngine.js` | Duplicate of primary engine. Excise/SADC logic should be ported to processingRoutes.js. | Port excise + SADC logic, then remove |
| `server/customs-engine/services/tariffService.js` | 68-record lookup superseded by primary engine's 6,731 record corpus. | Move `searchByDescription()` enhancement to classifier.js |
| `server/customs-engine/services/licenceService.js` | Superseded by licenceEngine.js | Remove |
| `server/customs-engine/services/cbcaService.js` | Superseded by cbcaEngine.js | Remove |
| `server/customs-engine/services/surtaxService.js` | Superseded by surtaxEngine.js | Remove |
| `server/customs-engine/services/validationService.js` | Superseded by validationEngine.js | Remove |
| `server/customs-engine/routes/customs.js` | Duplicate API surface. Routes to legacy engine. | Redirect `/api/customs/calculate` to `/api/customs/evaluate`; remove rest |
| `server/index.js` legacy `/api/extract` | Superseded by `/api/invoice/extract` Phase 2 | Remove endpoint block from index.js |
| `src/pages/LunaraeBOE copy.jsx` | Backup file. | Delete |

---

## 18. EXACT SPRINT 3 IMPLEMENTATION PLAN

### Sprint 3.0 — Immediate Fixes (1-2 days, zero risk)

1. **Add `reasons` column to `classification_reviews`**  
   File: `server/customs/intelligence/migration_v2.sql` (add ALTER TABLE statement)  
   File: `server/customs/review/reviewStore.js` — add `reasons` to INSERT and SELECT  
   File: `server/customs/review/reviewWorkflow.js` — pass `reasons[]` to `insertReview()`  
   No existing API changes required.

2. **Surface `reasons[]` in ReviewCenter DetailPanel**  
   File: `src/components/review/ReviewCenter.jsx` — add reasons section below alternatives  
   No backend changes.

3. **Add excise duty to processingRoutes.js**  
   File: `server/processing/processingRoutes.js` — add excise calculation (same pattern as VAT/surtax)  
   File: `server/processing/hybridClassifier.js` — return excise from tariff object  

4. **Fix `reviewedBy` to use authenticated user**  
   File: `server/customs/review/reviewRoutes.js` — replace `req.body.reviewedBy` with `req.user?.full_name || req.user?.email`

### Sprint 3.1 — AI Classification Engine (3-4 days, core deliverable)

5. **Create `server/processing/aiClassifier.js`**  
   - Input: `{ description, top3_predictions[], confidence, reasons[], context }` from static engine  
   - System prompt: include top-3 static predictions, descriptions, reasons, Zimbabwe tariff context  
   - User message: goods description + context (FOB value, country, quantity)  
   - OpenRouter model: pin to specific model (recommend `anthropic/claude-3-haiku` for speed/cost)  
   - Output: `{ hs_code, confidence, reasoning, validated: bool }`  
   - Validation: returned hs_code MUST exist in classifier corpus → if not, reject and use top static prediction  
   - Caching: cache AI results in `classification_cache` with `source='ai'`

6. **Wire AI classifier into hybridClassifier.js**  
   - When `needsAI=true` (confidence < 90%): call `aiClassifier.classify()`  
   - Replace `_source: 'ai_pending'` with actual AI result  
   - Add `ai_reasoning` field to line_items output  

7. **Store AI reasoning in classification_reviews**  
   - `reviewWorkflow.js` — if AI was used, store AI reasoning in `reasons` column  
   - `reviewStore.js` — retrieve reasoning for display in review UI

### Sprint 3.2 — Invoice-to-Worksheet Bridge (2-3 days, critical gap)

8. **Add `POST /api/worksheets/from-classification` route**  
   File: `server/routes/worksheets.js`  
   - Input: the `line_items[]` array from processingRoutes response + shipment header fields  
   - Auto-calculate worksheet totals from line_items  
   - Create worksheet record with status='draft'  
   - Auto-apply latest RBZ exchange rate from `exchange_rates` table

9. **Add "Save as Worksheet" to LunaraeBOE.jsx**  
   - Button visible after classification completes  
   - Collects shipment header data (importer, exporter, invoice number, transport mode)  
   - Calls `POST /api/worksheets/from-classification`  
   - Navigates to Worksheet view on success

10. **Fix approved HS propagation**  
    - `ClassificationReviewModal.jsx` — on approve success: call callback with `{index, approvedHs}`  
    - `LunaraeBOE.jsx` — callback updates local `lineItems[index].hs_code = approvedHs`  
    - Trigger re-run of tariff/duty calculation for that line

### Sprint 3.3 — Quality and Completeness (1-2 days)

11. **Add `hs_description` to processingRoutes output**  
    - `hybridClassifier.js` — include `hs_description: engineResult.tariff?.description || engineResult.classification?.predictions?.[0]?.description`  
    - `processingRoutes.js` — include in line_items object

12. **SADC/COMESA rate resolution in processingRoutes**  
    - Accept `country` in `context` body parameter  
    - Resolve trade agreement: check SADC/COMESA country lists  
    - Pass to hybridClassifier, use `tariff.duty.sadc` or `tariff.duty.comesa` when applicable

13. **Auto-apply RBZ rate to worksheets on export**  
    - `server/routes/worksheets.js` export route — if `exchange_rate` is null, fetch latest from `exchange_rates` where `currency='USD'`  
    - Calculate `total_payable_zwg = total_payable_usd * exchange_rate`

14. **Deprecate legacy routes**  
    - Redirect `/api/customs/calculate` to `/api/customs/evaluate` in `customsEngine.js` routes  
    - Remove legacy `/api/extract` from `server/index.js`  
    - Add deprecation warnings to legacy routes

---

## TABLE A — Requirements vs. Implementation Status

| Requirement | Already Exists | Partial | Missing | File(s) |
|-------------|---------------|---------|---------|---------|
| Document upload (PDF, Excel, CSV, DOCX, XML) | YES | | | `server/invoice/extractor.js` |
| Invoice row extraction (deterministic) | YES | | | `server/invoice/orchestrator.js`, parsers/ |
| Invoice row extraction (AI fallback) | YES | | | `server/invoice/parsers/aiParser.js` |
| HS code classification (static/deterministic) | YES | | | `server/customs/classifier.js` |
| **HS code classification (AI-powered)** | | | **MISSING** | Needs `server/processing/aiClassifier.js` |
| Tariff rate lookup (duty/VAT/surtax) | YES | | | `server/customs/tariffEngine.js` |
| Excise duty calculation | | PARTIAL | | `server/customs-engine/services/exciseService.js` (legacy only) |
| CBCA compliance check | YES | | | `server/customs/cbcaEngine.js` |
| Licence requirement check | YES | | | `server/customs/licenceEngine.js` |
| Confidence scoring | YES | | | `server/customs/classifier.js` |
| Reasoning/explanation trail | | PARTIAL | | `customsDecisionEngine.js` builds it, not stored in review |
| Alternative HS code suggestions | YES | | | `reviewWorkflow.js` top-5 predictions |
| Human review workflow (approve/reject) | YES | | | `server/customs/review/` |
| Reviewer sees reasoning | | | MISSING | Needs `reasons` in DB and UI |
| Approved HS propagation to session | | | MISSING | No callback in LunaraeBOE.jsx |
| Learning from approved classifications | YES | | | `reviewWorkflow.js` Dice similarity |
| SADC/COMESA rate resolution | | PARTIAL | | `customsEngine.js` (legacy only) |
| Vehicle age compliance (SI 157/2024) | | PARTIAL | | `restrictionsService.js` (legacy route only) |
| Worksheet creation (manual) | YES | | | `server/routes/worksheets.js` |
| **Invoice-to-worksheet auto-save** | | | **MISSING** | Needs from-classification route + UI button |
| Worksheet review/approval | YES | | | `worksheets.js` reviewed_by/approved_by |
| Excel export (5-sheet) | YES | | | `server/export/excelExporter.js` |
| HS description in Excel export | | PARTIAL | | `hs_description` field empty in processingRoutes output |
| Tax calculation per line | YES | | | `server/processing/processingRoutes.js` |
| RBZ exchange rate (ZWG) | YES | | | `server/intelligence/rbz/rbzService.js` |
| Auto-apply RBZ rate to worksheet | | | MISSING | Not wired in worksheets.js export |
| BOE XML generation | | PARTIAL | | `server/routes/boes.js` (disconnected from invoice pipeline) |
| Shadow analytics (accuracy monitoring) | YES | | | `server/customs/shadow/` |
| Knowledge base Q&A assistant | YES | | | `server/customs/intelligence/knowledgeAssistantRoutes.js` |
| DB-driven tariff overrides | YES | | | `tariff_rules` table + Phase 7H queries |
| SI document management | YES | | | `server/customs/intelligence/siRoutes.js` |

---

## TABLE B — Module Disposition

| Existing Module | Keep | Modify | Merge | Deprecate | Reason |
|----------------|------|--------|-------|-----------|--------|
| `server/customs/customsDecisionEngine.js` | YES | | | | Core v4.0.0 engine. Additive changes only. |
| `server/customs/classifier.js` | YES | | | | Accurate rate lookup after correct HS found. Needs synonym expansion. |
| `server/customs/review/reviewWorkflow.js` | YES | MODIFY | | | Add `reasons` persistence. Otherwise complete. |
| `server/customs/review/reviewStore.js` | YES | MODIFY | | | Add `reasons` column, store/retrieve. |
| `server/customs/review/reviewRoutes.js` | YES | MODIFY | | | Fix `reviewedBy` to use req.user. |
| `server/customs/tariffEngine.js` | YES | | | | 100% accurate rate lookup. No changes needed. |
| `server/customs/licenceEngine.js` | YES | | | | Complete. |
| `server/customs/cbcaEngine.js` | YES | | | | Complete. |
| `server/customs/surtaxEngine.js` | YES | | | | Complete. |
| `server/customs/validationEngine.js` | YES | | | | Complete. |
| `server/processing/hybridClassifier.js` | YES | MODIFY | | | Add AI classifier call when needsAI=true. |
| `server/processing/processingRoutes.js` | YES | MODIFY | | | Add excise, SADC/COMESA, hs_description, country param. |
| `server/processing/classificationCache.js` | YES | | | | Complete. |
| `server/processing/jobQueue.js` | YES | | | | Complete. |
| `server/invoice/extractor.js` | YES | | | | Phase 2 complete. Do not touch. |
| `server/invoice/orchestrator.js` | YES | | | | Phase 2 complete. Do not touch. |
| `server/invoice/parsers/aiParser.js` | YES | | | | AI row extraction. Working. |
| `server/invoice/invoiceRoutes.js` | YES | | | | Phase 2 complete. Extensions only. |
| `server/routes/worksheets.js` | YES | MODIFY | | | Add from-classification route, auto-RBZ. |
| `server/export/excelExporter.js` | YES | | | | 5-sheet export complete. |
| `server/customs/intelligence/` (all) | YES | | | | Knowledge management layer complete. |
| `server/intelligence/rbz/` | YES | | | | Exchange rates complete. |
| `server/customs/shadow/` | YES | | | | Shadow analytics complete. |
| `server/customs-engine/services/customsEngine.js` | | | MERGE | | Port excise + SADC logic to processingRoutes.js, then deprecate |
| `server/customs-engine/services/tariffService.js` | | | | DEPRECATE | Superseded by classifier.js (6,731 records vs 68) |
| `server/customs-engine/services/licenceService.js` | | | | DEPRECATE | Superseded by licenceEngine.js |
| `server/customs-engine/services/cbcaService.js` | | | | DEPRECATE | Superseded by cbcaEngine.js |
| `server/customs-engine/services/surtaxService.js` | | | | DEPRECATE | Superseded by surtaxEngine.js |
| `server/customs-engine/services/validationService.js` | | | | DEPRECATE | Superseded by validationEngine.js |
| `server/customs-engine/routes/customs.js` | | MODIFY | | | Redirect calculate/search to primary engine routes |
| `server/customs-engine/database/tariffCodes.json` | YES | | | | Still imported by primary engines as priority dataset |
| `server/customs-engine/database/cbcaRules.json` | YES | | | | Reference data — primary engines use JSON directly |
| `data/lunarae_knowledge_base.json` | YES | | | | 6,731-record source of truth. Do not modify directly. |
| `server/index.js` legacy `/api/extract` | | | | DEPRECATE | Superseded by `/api/invoice/extract` |
| `src/pages/LunaraeBOE copy.jsx` | | | | DEPRECATE | Backup file. Delete. |

---

## SPRINT 3 READY

The audit is complete and the implementation path is clear.

The platform has a solid, production-quality engine for tariff lookup, CBCA, licence, surtax, validation, review workflow, worksheet, and Excel export. The critical gap is the absence of a real AI classification module and the broken invoice-to-worksheet connection. Both are well-understood now and can be built against the existing plumbing without architectural changes.

The recommended Sprint 3 delivery order:
1. **3.0** — Quick wins: reasons column, reviewer authentication, excise duty (2 days)
2. **3.1** — AI classification engine: `aiClassifier.js` + hybridClassifier wiring (3-4 days)
3. **3.2** — Invoice-to-worksheet bridge: from-classification route + LunaraeBOE.jsx (2-3 days)
4. **3.3** — Quality: hs_description, SADC resolution, RBZ auto-apply, legacy deprecation (2 days)

Total Sprint 3 estimate: **9-11 development days** for full delivery.
