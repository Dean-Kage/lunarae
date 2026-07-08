'use strict';

const crypto = require('crypto');
const db     = require('../db');

function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
}

async function createJob({ companyId, userId, totalItems, contextJson }) {
  const id = newId();
  await db.query(
    `INSERT INTO processing_jobs
       (id, company_id, user_id, total_items, context_json, status)
     VALUES (?, ?, ?, ?, ?, 'queued')`,
    [id, companyId, userId, totalItems, JSON.stringify(contextJson)]
  );
  return id;
}

async function updateJob(id, { status, processedItems, failedChunks, resultJson, errorMessage } = {}) {
  const fields = [];
  const vals   = [];

  if (status         !== undefined) { fields.push('status = ?');          vals.push(status); }
  if (processedItems !== undefined) { fields.push('processed_items = ?'); vals.push(processedItems); }
  if (failedChunks   !== undefined) { fields.push('failed_chunks = ?');   vals.push(JSON.stringify(failedChunks)); }
  if (resultJson     !== undefined) {
    fields.push('result_json = ?');
    vals.push(typeof resultJson === 'string' ? resultJson : JSON.stringify(resultJson));
  }
  if (errorMessage !== undefined) { fields.push('error_message = ?'); vals.push(errorMessage); }

  if (!fields.length) return;
  vals.push(id);
  await db.query(`UPDATE processing_jobs SET ${fields.join(', ')} WHERE id = ?`, vals);
}

async function getJob(id) {
  const [rows] = await db.query('SELECT * FROM processing_jobs WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) return null;
  const row = rows[0];
  return {
    ...row,
    context_json:  safeJson(row.context_json),
    failed_chunks: safeJson(row.failed_chunks),
    result_json:   safeJson(row.result_json),
  };
}

async function listJobs(companyId, limit = 20) {
  const [rows] = await db.query(
    `SELECT id, status, total_items, processed_items, created_at, updated_at, error_message
     FROM processing_jobs WHERE company_id = ? ORDER BY created_at DESC LIMIT ?`,
    [companyId, limit]
  );
  return rows;
}

function safeJson(v) {
  if (!v) return null;
  try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return null; }
}

module.exports = { createJob, updateJob, getJob, listJobs };
