'use strict';

const router = require('express').Router();
const db     = require('../../db');
const verify = require('../../middleware/auth');
const requireRole = require('../../middleware/requireRole');
const { logTimeline } = require('./timelineLog');
const { ZW_VAT_RATE } = require('../../constants');

// GET /api/customs/intelligence/tariff
router.get('/', verify, async (req, res) => {
  try {
    const { search, status, limit: limitQ, offset: offsetQ } = req.query;
    const limit  = Math.min(parseInt(limitQ  || '100'), 500);
    const offset = parseInt(offsetQ || '0');
    const args   = [];
    const where  = [];

    if (status) { where.push('status = ?'); args.push(status); }
    else        { where.push("status != 'deleted'"); }
    if (search) {
      where.push('(hs_code LIKE ? OR description LIKE ?)');
      args.push(`%${search}%`, `%${search}%`);
    }
    const sql = `SELECT * FROM tariff_rules ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY hs_code ASC LIMIT ? OFFSET ?`;
    args.push(limit, offset);
    const [rows] = await db.query(sql, args);
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/tariff/:id/history  (kept for backwards compat)
router.get('/:id/history', verify, async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT * FROM tariff_versions WHERE tariff_rule_id = ? ORDER BY version_number DESC',
      [req.params.id]
    );
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/tariff/:id/versions
router.get('/:id/versions', verify, async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT * FROM tariff_versions WHERE tariff_rule_id = ? ORDER BY version_number DESC',
      [req.params.id]
    );
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/tariff/:hs  — by HS code
router.get('/hs/:hs', verify, async (req, res) => {
  try {
    const [[row]] = await db.query('SELECT * FROM tariff_rules WHERE hs_code = ? LIMIT 1', [req.params.hs]);
    if (!row) return res.status(404).json({ error: 'Not found' });
    return res.json({ data: row });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/customs/intelligence/tariff
router.post('/', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { hs_code, description, duty_rate, vat_rate, surtax_rate, cbca_required, licence_required } = req.body;
    const actor = req.user?.email || req.user?.full_name || 'admin';

    const [result] = await db.query(
      `INSERT INTO tariff_rules (hs_code, description, duty_rate, vat_rate, surtax_rate, cbca_required, licence_required)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [hs_code, description || null, duty_rate ?? 0, vat_rate ?? ZW_VAT_RATE, surtax_rate ?? 0, cbca_required ? 1 : 0, licence_required ? 1 : 0]
    );
    const ruleId = result.insertId;

    // Create initial version
    await db.query(
      `INSERT INTO tariff_versions (tariff_rule_id, version_number, effective_from, duty_rate, vat_rate, surtax_rate, cbca_required, licence_required, status, approved_by, change_reason)
       VALUES (?, 1, CURDATE(), ?, ?, ?, ?, ?, 'active', ?, 'Initial creation')`,
      [ruleId, duty_rate ?? 0, vat_rate ?? ZW_VAT_RATE, surtax_rate ?? 0, cbca_required ? 1 : 0, licence_required ? 1 : 0, actor]
    );

    const [[row]] = await db.query('SELECT * FROM tariff_rules WHERE id = ?', [ruleId]);
    await logTimeline({ category: 'tariff', event_type: 'created', event_title: `Tariff rule added: HS ${hs_code}`, entity_type: 'tariff_rule', entity_id: ruleId, actor });
    return res.status(201).json({ data: row });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/customs/intelligence/tariff/:id — versioned update, never overwrites history
router.put('/:id', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const actor  = req.user?.email || req.user?.full_name || 'admin';
    const { duty_rate, vat_rate, surtax_rate, cbca_required, licence_required, description, change_reason } = req.body;

    const [[current]] = await db.query('SELECT * FROM tariff_rules WHERE id = ?', [id]);
    if (!current) return res.status(404).json({ error: 'Rule not found' });

    const [[vmax]] = await db.query(
      'SELECT COALESCE(MAX(version_number), 0) AS vmax FROM tariff_versions WHERE tariff_rule_id = ?',
      [id]
    );
    const nextVersion = (vmax?.vmax || 0) + 1;

    // Archive current active version
    await db.query(
      "UPDATE tariff_versions SET status = 'historical', effective_to = CURDATE() WHERE tariff_rule_id = ? AND status = 'active'",
      [id]
    );

    const newDuty    = duty_rate    != null ? duty_rate    : current.duty_rate;
    const newVat     = vat_rate     != null ? vat_rate     : current.vat_rate;
    const newSurtax  = surtax_rate  != null ? surtax_rate  : current.surtax_rate;
    const newCbca    = cbca_required    != null ? (cbca_required    ? 1 : 0) : current.cbca_required;
    const newLicence = licence_required != null ? (licence_required ? 1 : 0) : current.licence_required;

    // Create new active version
    await db.query(
      `INSERT INTO tariff_versions (tariff_rule_id, version_number, effective_from, duty_rate, vat_rate, surtax_rate, cbca_required, licence_required, status, approved_by, change_reason)
       VALUES (?, ?, CURDATE(), ?, ?, ?, ?, ?, 'active', ?, ?)`,
      [id, nextVersion, newDuty, newVat, newSurtax, newCbca, newLicence, actor, change_reason || null]
    );

    // Update live rule
    await db.query(
      `UPDATE tariff_rules SET duty_rate=?, vat_rate=?, surtax_rate=?, cbca_required=?, licence_required=?, description=COALESCE(?,description) WHERE id=?`,
      [newDuty, newVat, newSurtax, newCbca, newLicence, description || null, id]
    );

    const [[updated]] = await db.query('SELECT * FROM tariff_rules WHERE id = ?', [id]);
    await logTimeline({
      category: 'tariff', event_type: 'updated',
      event_title: `Tariff HS ${current.hs_code} updated to v${nextVersion}`,
      event_detail: { old_duty: current.duty_rate, new_duty: newDuty, change_reason },
      entity_type: 'tariff_rule', entity_id: id, actor,
    });
    return res.json({ data: updated, version: nextVersion });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/customs/intelligence/tariff/:id — soft delete
router.delete('/:id', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const actor = req.user?.email || 'admin';
    const [[row]] = await db.query('SELECT hs_code FROM tariff_rules WHERE id = ?', [id]);
    await db.query("UPDATE tariff_rules SET status = 'inactive' WHERE id = ?", [id]);
    await logTimeline({ category: 'tariff', event_type: 'deactivated', event_title: `Tariff deactivated: HS ${row?.hs_code}`, entity_type: 'tariff_rule', entity_id: id, actor });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/customs/intelligence/tariff/:id/restore/:versionId
router.post('/:id/restore/:versionId', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id, versionId } = req.params;
    const actor = req.user?.email || 'admin';

    const [[ver]] = await db.query('SELECT * FROM tariff_versions WHERE id = ?', [versionId]);
    if (!ver) return res.status(404).json({ error: 'Version not found' });

    const [[vmax]] = await db.query('SELECT COALESCE(MAX(version_number), 0) AS vmax FROM tariff_versions WHERE tariff_rule_id = ?', [id]);
    const nextVersion = (vmax?.vmax || 0) + 1;

    await db.query("UPDATE tariff_versions SET status = 'historical', effective_to = CURDATE() WHERE tariff_rule_id = ? AND status = 'active'", [id]);
    await db.query(
      `INSERT INTO tariff_versions (tariff_rule_id, version_number, effective_from, duty_rate, vat_rate, surtax_rate, cbca_required, licence_required, status, approved_by, change_reason)
       VALUES (?, ?, CURDATE(), ?, ?, ?, ?, ?, 'active', ?, ?)`,
      [id, nextVersion, ver.duty_rate, ver.vat_rate, ver.surtax_rate, ver.cbca_required, ver.licence_required, actor, `Restored from v${ver.version_number}`]
    );
    await db.query(
      'UPDATE tariff_rules SET duty_rate=?, vat_rate=?, surtax_rate=?, cbca_required=?, licence_required=? WHERE id=?',
      [ver.duty_rate, ver.vat_rate, ver.surtax_rate, ver.cbca_required, ver.licence_required, id]
    );

    await logTimeline({ category: 'tariff', event_type: 'restored', event_title: `Tariff restored to v${ver.version_number}`, entity_type: 'tariff_rule', entity_id: id, actor });
    return res.json({ success: true, version: nextVersion });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
