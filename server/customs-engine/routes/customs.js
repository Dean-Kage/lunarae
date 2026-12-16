'use strict';

/**
 * customs-engine/routes/customs.js — LEGACY ROUTE FILE
 *
 * SPRINT 3 DEPRECATION:
 *   The routes /calculate, /search, /cbca-check, /licence-check, /surtax
 *   have been redirected to the primary customs engine (server/customs/).
 *   The primary engine uses 6,731 tariff records vs. this engine's 68.
 *
 *   Routes retained as-is (not superseded by primary engine):
 *     GET /api/customs/lookup/:hsCode   — still uses legacy tariffService (68 enriched records)
 *     POST /api/customs/validate        — still uses legacy validationService
 *     POST /api/customs/restriction-check — restrictionsService (unique vehicle age logic)
 *     POST /api/customs/vehicle-check   — restrictionsService (SI 157/2024)
 *     GET /api/customs/excise/:hsCode   — exciseService
 *     GET /api/customs/health           — health check
 *
 *   Use /api/customs/evaluate for single-item full decision (primary engine).
 */

const express             = require('express');
const verify              = require('../../middleware/auth');
const { customsEngineLimiter } = require('../../middleware/rateLimiter');
const router              = express.Router();
const restrictionsService = require('../services/restrictionsService');
const exciseService       = require('../services/exciseService');
const tariffService       = require('../services/tariffService');
const validationService   = require('../services/validationService');

// ── Primary engine imports (for redirected routes) ────────────────────────────
const { evaluate }        = require('../../customs/customsDecisionEngine');
const { classify }        = require('../../customs/classifier');
const { lookupCbca }      = require('../../customs/cbcaEngine');
const { lookupLicence }   = require('../../customs/licenceEngine');
const { lookupSurtax }    = require('../../customs/surtaxEngine');

function ok(res, data) {
  return res.json({ success: true, data });
}

function err(res, status, message, details) {
  return res.status(status).json({ success: false, error: message, details: details || null });
}

// ── GET /api/customs/lookup/:hsCode ──────────────────────────────────────────
// Legacy 68-record lookup — kept for backward compat with existing integrations
router.get('/lookup/:hsCode', verify, customsEngineLimiter, (req, res) => {
  try {
    const { hsCode } = req.params;
    if (!hsCode) return err(res, 400, 'hsCode is required');

    const legacyResult = tariffService.getFullTariff ? tariffService.getFullTariff(hsCode, 'general') : null;
    if (!legacyResult) {
      return err(res, 404, `HS code ${hsCode} not found in tariff database`);
    }
    return ok(res, legacyResult);
  } catch (e) {
    return err(res, 500, e.message);
  }
});

// ── GET /api/customs/search?q=description ────────────────────────────────────
// REDIRECTED: now uses primary 6,731-record classifier
router.get('/search', verify, customsEngineLimiter, (req, res) => {
  console.warn('[DEPRECATED] Legacy customs route accessed: GET /api/customs/search — redirected to primary 6,731-record classifier');
  try {
    const { q } = req.query;
    if (!q || q.length < 2) return err(res, 400, 'Query parameter "q" must be at least 2 characters');

    const results = classify({ description: q });
    const mapped  = results.map(r => ({
      hs_code:     r.hsCode,
      description: r.description,
      confidence:  r.confidence,
      chapter:     r.chapter,
    }));
    return ok(res, { query: q, count: mapped.length, results: mapped, _engine_warning: 'Legacy route — using primary 6,731-record classifier' });
  } catch (e) {
    return err(res, 500, e.message);
  }
});

// ── POST /api/customs/validate ────────────────────────────────────────────────
// Legacy validation — kept as-is (validationService is not superseded in all cases)
router.post('/validate', verify, customsEngineLimiter, (req, res) => {
  try {
    const { hsCode, cifValue, fobValue, country, importerType } = req.body;
    if (!hsCode) return err(res, 400, 'hsCode is required');

    const result = validationService.validateImport({ hsCode, cifValue, fobValue, country, importerType });
    return ok(res, result);
  } catch (e) {
    return err(res, 500, e.message);
  }
});

// ── POST /api/customs/calculate ──────────────────────────────────────────────
// REDIRECTED: now uses primary engine (customsDecisionEngine.evaluate)
router.post('/calculate', verify, customsEngineLimiter, async (req, res) => {
  console.warn('[DEPRECATED] Legacy customs route accessed: POST /api/customs/calculate — redirected to primary engine. Use POST /api/customs/evaluate instead.');
  try {
    const { hsCode, cifValue, fobValue, country, description } = req.body;
    if (!hsCode)   return err(res, 400, 'hsCode is required');
    if (!cifValue) return err(res, 400, 'cifValue (USD) is required');

    const cif = parseFloat(cifValue);
    const fob = fobValue ? parseFloat(fobValue) : cif * 0.85;

    // Use description+hsCode as the classify input so the primary engine resolves tariff
    const result = await evaluate({
      description: description || hsCode,
      fobValue:    fob,
      quantity:    1,
    });

    // Return backward-compatible response shape with additive warning field
    return ok(res, {
      ...result,
      _engine_warning: 'Legacy route — redirected to primary engine v4.0.0. Use POST /api/customs/evaluate for full response.',
    });
  } catch (e) {
    return err(res, 400, e.message);
  }
});

// ── POST /api/customs/licence-check ──────────────────────────────────────────
// REDIRECTED: now uses primary licenceEngine
router.post('/licence-check', verify, customsEngineLimiter, (req, res) => {
  console.warn('[DEPRECATED] Legacy customs route accessed: POST /api/customs/licence-check — redirected to primary licenceEngine');
  try {
    const { hsCode, type = 'both' } = req.body;
    if (!hsCode) return err(res, 400, 'hsCode is required');

    const info   = lookupLicence(hsCode);
    const result = { hs_code: hsCode, _engine_warning: 'Legacy route — using primary licenceEngine (SI 122/2017, SI 59/2026)' };

    if (type === 'import' || type === 'both') {
      result.import = {
        required:   !!(info.importLicenceRequired),
        authority:  info.authority || null,
        permit:     info.licenceName || null,
        notes:      info.notes || null,
        references: info.si_references || [],
      };
    }
    if (type === 'export' || type === 'both') {
      result.export = {
        required: false, // primary engine focuses on import licences
        authority: null,
        permit: null,
      };
    }
    return ok(res, result);
  } catch (e) {
    return err(res, 500, e.message);
  }
});

// ── POST /api/customs/cbca-check ─────────────────────────────────────────────
// REDIRECTED: now uses primary cbcaEngine
router.post('/cbca-check', verify, customsEngineLimiter, (req, res) => {
  console.warn('[DEPRECATED] Legacy customs route accessed: POST /api/customs/cbca-check — redirected to primary cbcaEngine');
  try {
    const { hsCode, fobValue } = req.body;
    if (!hsCode) return err(res, 400, 'hsCode is required');

    const fob    = fobValue ? parseFloat(fobValue) : undefined;
    const result = lookupCbca(hsCode, fob);
    return ok(res, { ...result, _engine_warning: 'Legacy route — using primary cbcaEngine (SI 35/2024)' });
  } catch (e) {
    return err(res, 500, e.message);
  }
});

// ── POST /api/customs/restriction-check ──────────────────────────────────────
// NOT REDIRECTED: restrictionsService has unique vehicle age logic (SI 157/2024)
router.post('/restriction-check', verify, customsEngineLimiter, (req, res) => {
  try {
    const { hsCode, direction = 'import' } = req.body;
    if (!hsCode) return err(res, 400, 'hsCode is required');

    const result = {};
    if (direction === 'import' || direction === 'both') {
      result.import = restrictionsService.getImportRestrictions(hsCode);
    }
    if (direction === 'export' || direction === 'both') {
      result.export = restrictionsService.getExportRestrictions(hsCode);
    }
    return ok(res, result);
  } catch (e) {
    return err(res, 500, e.message);
  }
});

// ── POST /api/customs/vehicle-check ──────────────────────────────────────────
// NOT REDIRECTED: unique vehicle age compliance check (SI 157/2024)
router.post('/vehicle-check', verify, customsEngineLimiter, (req, res) => {
  try {
    const { hsCode, yearOfManufacture } = req.body;
    if (!hsCode)            return err(res, 400, 'hsCode is required');
    if (!yearOfManufacture) return err(res, 400, 'yearOfManufacture is required');

    const result = restrictionsService.checkVehicleAgeCompliance(hsCode, parseInt(yearOfManufacture, 10));
    return ok(res, result);
  } catch (e) {
    return err(res, 500, e.message);
  }
});

// ── GET /api/customs/surtax/:hsCode ─────────────────────────────────────────
// REDIRECTED: now uses primary surtaxEngine
router.get('/surtax/:hsCode', verify, customsEngineLimiter, (req, res) => {
  console.warn('[DEPRECATED] Legacy customs route accessed: GET /api/customs/surtax/:hsCode — redirected to primary surtaxEngine');
  try {
    const result = lookupSurtax(req.params.hsCode);
    return ok(res, { ...result, _engine_warning: 'Legacy route — using primary surtaxEngine (SI 50A/2025)' });
  } catch (e) {
    return err(res, 500, e.message);
  }
});

// ── GET /api/customs/excise/:hsCode ─────────────────────────────────────────
// Kept: excise not yet fully replicated in primary engine
router.get('/excise/:hsCode', verify, customsEngineLimiter, (req, res) => {
  try {
    const info = exciseService.getExciseInfo(req.params.hsCode);
    return ok(res, info);
  } catch (e) {
    return err(res, 500, e.message);
  }
});

// ── GET /api/customs/health ──────────────────────────────────────────────────
router.get('/health', (req, res) => {
  return ok(res, {
    status:  'ok',
    engine:  'Lunarae Customs Intelligence Engine — Legacy Routes (Sprint 3 partial deprecation)',
    primary: 'POST /api/customs/evaluate (primary engine v4.0.0)',
    country: 'Zimbabwe',
    vat:     '15.5%',
    si:      ['SI 35/2024','SI 50A/2025','SI 54/2024','SI 59/2026','SI 5/2023','SI 157/2024','SI 122/2017'],
    timestamp: new Date().toISOString(),
    _deprecation_notice: 'Routes /calculate, /search, /cbca-check, /licence-check, /surtax have been redirected to the primary 6,731-record engine. This endpoint will be fully removed in Sprint 4.',
  });
});

module.exports = router;
