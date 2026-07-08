'use strict';

const router            = require('express').Router();
const verify            = require('../middleware/auth');
const { classifyChunk } = require('./hybridClassifier');
const { getCacheStats } = require('./classificationCache');
const { createJob, updateJob, getJob, listJobs } = require('./jobQueue');

const CHUNK_SIZE    = 50;
const MAX_WORKERS   = 5;
const QUEUE_THRESHOLD = 1000;

// ── POST /api/process/classify-items ─────────────────────────────────────────
// Hybrid classification for a single chunk (≤50 items).
// Called by the frontend parallel runner.
router.post('/classify-items', verify, async (req, res) => {
  const { items, context = {} } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'items array is required' });
  }
  if (items.length > CHUNK_SIZE) {
    return res.status(400).json({ error: `Max ${CHUNK_SIZE} items per request — split into smaller chunks` });
  }

  try {
    const classified = await classifyChunk(items, 10);

    const freightShare   = Number(context.freightShare   ?? 0.005);
    const insuranceShare = Number(context.insuranceShare ?? 0.001);

    const line_items = items.map((item, i) => {
      const cl          = classified[i] || {};
      const duty_rate   = cl.duty_rate ?? 0;
      const fob         = Number(item.value) || 0;
      const cif         = fob * (1 + freightShare + insuranceShare);
      const duty        = cif * duty_rate;
      const vatRate     = cl.tariff?.vat?.applicable ? (cl.tariff.vat.rate || 15) / 100 : 0;
      const vat         = (cif + duty) * vatRate;
      const surtaxRate  = cl.surtax?.surtaxApplicable ? (cl.surtax.surtaxRate || 0) / 100 : 0;
      const surtax      = cif * surtaxRate;

      const cbca_req = cl.cbca_required    || false;
      const lic_req  = cl.licence_required || false;
      const compliance_status = cbca_req && lic_req ? 'CBCA+LICENCE'
                              : cbca_req            ? 'CBCA_REQUIRED'
                              : lic_req             ? 'LICENCE_REQUIRED'
                              : 'CLEAR';

      return {
        line_no:               item.no,
        description:           item.desc,
        hs_code:               cl.hs_code || item.hs || '00000000',
        quantity:              item.qty || 1,
        unit_value_usd:        item.qty ? +(fob / item.qty).toFixed(4) : 0,
        fob_value_usd:         +fob.toFixed(2),
        cif_value_usd:         +cif.toFixed(2),
        duty_rate,
        customs_duty_usd:      +duty.toFixed(2),
        vat_base_usd:          +(cif + duty).toFixed(2),
        vat_usd:               +vat.toFixed(2),
        surtax_usd:            +surtax.toFixed(2),
        total_duty_usd:        +(duty + vat + surtax).toFixed(2),
        cbca_required:         cbca_req,
        import_licence_required: lic_req,
        compliance_status,
        confidence:            cl.confidence    || 0,
        review_required:       cl.reviewRequired || false,
        permit_notes:          '',
        _source:               cl.fromCache ? 'cache' : (cl.needsAI ? 'ai_pending' : 'engine'),
      };
    });

    return res.json({ line_items });

  } catch (err) {
    console.error('[process/classify-items]', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/process/queue ───────────────────────────────────────────────────
// Submit a large invoice (>QUEUE_THRESHOLD items) for async background processing.
router.post('/queue', verify, async (req, res) => {
  const { items, context = {} } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'items array is required' });
  }

  const { company_id, id: user_id } = req.user;
  try {
    const jobId = await createJob({
      companyId:   company_id,
      userId:      user_id,
      totalItems:  items.length,
      contextJson: { items, context },
    });

    // Kick off background processing — fire-and-forget
    processJobAsync(jobId, items, context).catch(e =>
      console.error(`[jobQueue] Job ${jobId} error:`, e.message)
    );

    return res.json({ jobId, status: 'queued', total_items: items.length });

  } catch (err) {
    console.error('[process/queue]', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/process/jobs/:id ─────────────────────────────────────────────────
router.get('/jobs/:id', verify, async (req, res) => {
  try {
    const job = await getJob(req.params.id);
    if (!job)                             return res.status(404).json({ error: 'Job not found' });
    if (job.company_id !== req.user.company_id) return res.status(403).json({ error: 'Forbidden' });
    return res.json({ job });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/process/jobs ─────────────────────────────────────────────────────
router.get('/jobs', verify, async (req, res) => {
  try {
    const jobs = await listJobs(req.user.company_id);
    return res.json({ jobs });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/process/cache/stats ──────────────────────────────────────────────
router.get('/cache/stats', verify, async (req, res) => {
  try {
    const stats = await getCacheStats();
    return res.json({ stats });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── Background job runner ─────────────────────────────────────────────────────
async function processJobAsync(jobId, items, context) {
  await updateJob(jobId, { status: 'processing' });

  const chunks = [];
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    chunks.push(items.slice(i, i + CHUNK_SIZE));
  }

  const freightShare   = Number(context.freightShare   ?? 0.005);
  const insuranceShare = Number(context.insuranceShare ?? 0.001);

  const allItems    = [];
  const failedChunks = [];
  let   processed   = 0;

  for (let wave = 0; wave < chunks.length; wave += MAX_WORKERS) {
    const waveChunks = chunks.slice(wave, wave + MAX_WORKERS);

    const waveResults = await Promise.allSettled(
      waveChunks.map(chunk => classifyChunk(chunk, 10))
    );

    for (let wi = 0; wi < waveResults.length; wi++) {
      const r         = waveResults[wi];
      const chunkIdx  = wave + wi;
      const chunk     = waveChunks[wi];

      if (r.status === 'fulfilled') {
        r.value.forEach((cl, ii) => {
          const item      = chunk[ii];
          const fob       = Number(item.value) || 0;
          const cif       = fob * (1 + freightShare + insuranceShare);
          const duty_rate = cl.duty_rate ?? 0;
          const duty      = cif * duty_rate;

          const cbca_r = cl.cbca_required    || false;
          const lic_r  = cl.licence_required || false;
          allItems.push({
            line_no:           item.no,
            description:       item.desc,
            hs_code:           cl.hs_code || item.hs || '00000000',
            quantity:          item.qty  || 1,
            fob_value_usd:     +fob.toFixed(2),
            cif_value_usd:     +cif.toFixed(2),
            duty_rate,
            customs_duty_usd:  +duty.toFixed(2),
            vat_base_usd:      +cif.toFixed(2),
            vat_usd:           0,
            total_duty_usd:    +duty.toFixed(2),
            cbca_required:     cbca_r,
            import_licence_required: lic_r,
            compliance_status: cbca_r && lic_r ? 'CBCA+LICENCE' : cbca_r ? 'CBCA_REQUIRED' : lic_r ? 'LICENCE_REQUIRED' : 'CLEAR',
            confidence:        cl.confidence    || 0,
            review_required:   cl.reviewRequired || false,
            permit_notes:      '',
          });
        });
        processed += chunk.length;
      } else {
        failedChunks.push(chunkIdx);
        console.warn(`[jobQueue] chunk ${chunkIdx} failed:`, r.reason?.message);
      }
    }

    await updateJob(jobId, { processedItems: processed, failedChunks });
  }

  const status = failedChunks.length === 0 ? 'done' : 'partial';
  await updateJob(jobId, {
    status,
    processedItems: processed,
    failedChunks,
    resultJson: { line_items: allItems },
  });
  console.log(`[jobQueue] Job ${jobId} ${status}: ${processed} items, ${failedChunks.length} failed chunks`);
}

module.exports = router;
