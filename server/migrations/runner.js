'use strict'
/**
 * Lunarae migration runner — ordered, idempotent, ledger-tracked, reversible.
 *
 *   node server/migrations/runner.js status            read-only: ledger vs available
 *   node server/migrations/runner.js plan              read-only: what `up` would do (checks live schema)
 *   node server/migrations/runner.js up   --apply --backup <file>
 *   node server/migrations/runner.js down <id> --apply --backup <file>
 *
 * Writes require ALL of:
 *   --apply                         explicit intent
 *   --backup <path>                 an existing, non-empty backup file of this database
 *   MIGRATE_CONFIRM_DB=<db name>    must equal the database you are connected to
 *
 * Every migration step checks the live schema first (hasTable / hasColumn /
 * hasIndex), so re-running is safe and adopting an existing database works.
 * The ledger records exactly which objects a migration CREATED; `down` only
 * reverts those — pre-existing tables/columns are never dropped.
 */
const fs     = require('fs')
const path   = require('path')
const crypto = require('crypto')

const LEDGER = 'schema_migrations'

function loadMigrations(dir = __dirname) {
  return fs.readdirSync(dir)
    .filter(f => /^\d{4}_[a-z0-9_]+\.js$/.test(f))
    .sort()
    .map(f => {
      const file = path.join(dir, f)
      const m = require(file)
      const checksum = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16)
      if (!m.id || !m.name || typeof m.up !== 'function' || typeof m.down !== 'function' || typeof m.verify !== 'function') {
        throw new Error(`Migration ${f} must export { id, name, up, down, verify }`)
      }
      if (f.slice(0, 4) !== m.id) throw new Error(`Migration ${f}: id ${m.id} does not match filename`)
      return { ...m, file: f, checksum }
    })
}

/** Schema helpers bound to a db pool. `dryRun` records intended actions instead of executing. */
function makeCtx(db, { dryRun = false } = {}) {
  const actions = []
  const created = []
  const q = async (sql, params = []) => (await db.query(sql, params))[0]
  const ctx = {
    actions, created, dryRun,
    async query(sql, params) { if (dryRun) { actions.push(sql.trim().split('\n')[0].slice(0, 120)); return [] } return q(sql, params) },
    async hasTable(t) {
      const r = await q('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [t])
      return Number(r[0].n) > 0
    },
    async hasColumn(t, c) {
      const r = await q('SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [t, c])
      return Number(r[0].n) > 0
    },
    async hasIndex(t, i) {
      const r = await q('SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?', [t, i])
      return Number(r[0].n) > 0
    },
    async createTable(name, ddl) {
      if (await ctx.hasTable(name)) return false
      await ctx.query(ddl); created.push({ type: 'table', name }); return true
    },
    async addColumn(table, column, definition) {
      if (!(await ctx.hasTable(table))) throw new Error(`precondition failed: table ${table} does not exist`)
      if (await ctx.hasColumn(table, column)) return false
      await ctx.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`)
      created.push({ type: 'column', table, name: column }); return true
    },
    async addIndex(table, index, columnsSql, kind = 'INDEX') {
      if (await ctx.hasIndex(table, index)) return false
      await ctx.query(`ALTER TABLE \`${table}\` ADD ${kind} \`${index}\` (${columnsSql})`)
      created.push({ type: 'index', table, name: index }); return true
    },
  }
  return ctx
}

async function ensureLedger(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS ${LEDGER} (
    id           CHAR(4)      NOT NULL PRIMARY KEY,
    name         VARCHAR(120) NOT NULL,
    checksum     CHAR(16)     NOT NULL,
    created_objects JSON      NULL,
    applied_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    duration_ms  INT          NOT NULL DEFAULT 0,
    applied_by   VARCHAR(120) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
}

async function ledgerRows(db) {
  const [[t]] = await db.query('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [LEDGER])
  if (!Number(t.n)) return []
  const [rows] = await db.query(`SELECT id, name, checksum, created_objects, applied_at FROM ${LEDGER} ORDER BY id`)
  return rows
}

async function status(db, migrations = loadMigrations()) {
  const applied = new Map((await ledgerRows(db)).map(r => [r.id, r]))
  return migrations.map(m => {
    const a = applied.get(m.id)
    return { id: m.id, name: m.name, applied: !!a, applied_at: a ? a.applied_at : null,
             checksum_changed: !!a && a.checksum !== m.checksum }
  })
}

async function plan(db, migrations = loadMigrations()) {
  const st = await status(db, migrations)
  const out = []
  for (const m of migrations) {
    if (st.find(s => s.id === m.id).applied) continue
    const ctx = makeCtx(db, { dryRun: true })
    await m.up(ctx)
    out.push({ id: m.id, name: m.name, actions: ctx.actions })
  }
  return out
}

function assertWriteAllowed({ apply, backup, confirmDb, actualDb }) {
  if (!apply) throw new Error('Refusing to write: pass --apply')
  if (!backup || !fs.existsSync(backup) || fs.statSync(backup).size === 0) {
    throw new Error('Refusing to write: --backup must point to an existing, non-empty backup of this database')
  }
  if (!confirmDb || confirmDb !== actualDb) {
    throw new Error(`Refusing to write: set MIGRATE_CONFIRM_DB to the target database name (connected to "${actualDb}")`)
  }
}

async function up(db, opts, migrations = loadMigrations()) {
  const [[{ dbname }]] = await db.query('SELECT DATABASE() AS dbname')
  assertWriteAllowed({ ...opts, actualDb: dbname })
  await ensureLedger(db)
  const done = []
  for (const s of await status(db, migrations)) {
    if (s.checksum_changed) throw new Error(`Migration ${s.id} was modified after being applied — refusing to continue`)
  }
  for (const m of migrations) {
    if ((await status(db, [m]))[0].applied) continue
    const t0 = Date.now()
    const ctx = makeCtx(db)
    await m.up(ctx)
    const problems = await m.verify(ctx)
    if (problems && problems.length) throw new Error(`Migration ${m.id} verification failed: ${problems.join('; ')}`)
    await db.query(`INSERT INTO ${LEDGER} (id, name, checksum, created_objects, duration_ms, applied_by) VALUES (?, ?, ?, ?, ?, ?)`,
      [m.id, m.name, m.checksum, JSON.stringify(ctx.created), Date.now() - t0, opts.appliedBy || null])
    done.push({ id: m.id, name: m.name, created: ctx.created })
  }
  return done
}

async function down(db, id, opts, migrations = loadMigrations()) {
  const [[{ dbname }]] = await db.query('SELECT DATABASE() AS dbname')
  assertWriteAllowed({ ...opts, actualDb: dbname })
  const rows = await ledgerRows(db)
  const last = rows[rows.length - 1]
  if (!last || last.id !== id) throw new Error(`Only the most recently applied migration can be reverted (latest: ${last ? last.id : 'none'})`)
  const m = migrations.find(x => x.id === id)
  if (!m) throw new Error(`Migration ${id} not found on disk`)
  const created = typeof last.created_objects === 'string' ? JSON.parse(last.created_objects || '[]') : (last.created_objects || [])
  const ctx = makeCtx(db)
  await m.down(ctx, created)
  await db.query(`DELETE FROM ${LEDGER} WHERE id = ?`, [id])
  return { id, reverted: created }
}

/** Shared down(): revert only what this migration created, newest first. */
async function revertCreated(ctx, created) {
  for (const o of [...created].reverse()) {
    if (o.type === 'table')  await ctx.query(`DROP TABLE IF EXISTS \`${o.name}\``)
    if (o.type === 'column') await ctx.query(`ALTER TABLE \`${o.table}\` DROP COLUMN \`${o.name}\``)
    if (o.type === 'index')  await ctx.query(`ALTER TABLE \`${o.table}\` DROP INDEX \`${o.name}\``)
  }
}

module.exports = { loadMigrations, makeCtx, status, plan, up, down, revertCreated, assertWriteAllowed, LEDGER }

if (require.main === module) {
  ;(async () => {
    const [cmd, arg] = process.argv.slice(2)
    const flag = n => { const i = process.argv.indexOf(n); return i > 0 ? (process.argv[i + 1] || true) : null }
    const ENV_PATH = fs.existsSync(path.join(__dirname, '..', '.env')) ? path.join(__dirname, '..', '.env') : path.join(__dirname, '..', '..', '.env')
    require('dotenv').config({ path: ENV_PATH })
    const db = require('../db')
    try {
      if (cmd === 'status') console.table(await status(db))
      else if (cmd === 'plan') for (const p of await plan(db)) { console.log(`\n${p.id} ${p.name}`); p.actions.forEach(a => console.log('   ', a)); if (!p.actions.length) console.log('    (nothing to do — already in place)') }
      else if (cmd === 'up') console.log(JSON.stringify(await up(db, { apply: !!flag('--apply'), backup: flag('--backup'), confirmDb: process.env.MIGRATE_CONFIRM_DB, appliedBy: process.env.USER || process.env.USERNAME }), null, 2))
      else if (cmd === 'down') console.log(JSON.stringify(await down(db, arg, { apply: !!flag('--apply'), backup: flag('--backup'), confirmDb: process.env.MIGRATE_CONFIRM_DB }), null, 2))
      else console.log('usage: runner.js status | plan | up --apply --backup <file> | down <id> --apply --backup <file>')
    } catch (e) { console.error('✗', e.message); process.exitCode = 1 } finally { await db.end().catch(() => {}) }
  })()
}
