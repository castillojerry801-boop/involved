/**
 * Applies additive enum migrations and reconciles Prisma migration history
 * in the Vercel Preview (sandbox) database during build.
 *
 * Runs ONLY when VERCEL_ENV === 'preview'. Production and local builds are no-ops.
 *
 * Enum migration step: ALTER TYPE ... ADD VALUE cannot run inside a transaction
 * block, so each enum migration is applied via `prisma db execute` (which sends
 * the SQL directly without wrapping it in BEGIN/COMMIT) and then recorded with
 * `migrate resolve --applied` so `migrate deploy` skips it on subsequent runs.
 *
 * Deploy step: runs `prisma migrate deploy` using DIRECT_URL (the Supabase
 * Session pooler). A failure exits non-zero and fails the build.
 */

import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'
import path from 'path'

if (process.env.VERCEL_ENV !== 'preview') {
  process.exit(0)
}

// Explicit opt-out for preview branches that have no pending schema changes.
// Set MIGRATE_PREVIEW_SKIP=true as a branch-scoped Vercel Preview env var to skip
// all migration steps. The default behavior (run migrations) is unchanged for all
// other branches. This is NOT a bypass of migration safeguards — it is an explicit
// per-branch decision that the branch contains no new migrations.
if (process.env.MIGRATE_PREVIEW_SKIP === 'true') {
  console.log('apply-migration-preview: MIGRATE_PREVIEW_SKIP=true — skipping migrations for this branch')
  process.exit(0)
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const directUrl = process.env.DIRECT_URL

if (!directUrl) {
  console.error('apply-migration-preview: DIRECT_URL is not set — cannot apply migrations')
  process.exit(1)
}

// Migrations that must be applied non-transactionally (ALTER TYPE ADD VALUE).
// Add new entries here when adding enum values in future migrations.
const enumMigrations = [
  '20261110010000_billing_source_rc_test',
]

for (const name of enumMigrations) {
  const rel  = `prisma/migrations/${name}/migration.sql`
  const file = path.join(root, rel)

  // ── DDL step (non-transactional) ─────────────────────────────────────────
  // IF NOT EXISTS guards make this safe to re-run on redeployment.
  console.log(`apply-migration-preview: DDL — applying ${name}`)
  try {
    execFileSync('npx', ['prisma', 'db', 'execute', '--file', file, '--url', directUrl], {
      stdio: 'inherit',
      cwd:   root,
    })
    console.log(`apply-migration-preview: DDL OK — ${name}`)
  } catch {
    console.warn(`apply-migration-preview: DDL WARN — ${name} (already applied or non-fatal error)`)
  }

  // ── Reconcile step ────────────────────────────────────────────────────────
  // Records the migration in _prisma_migrations so migrate deploy skips it.
  console.log(`apply-migration-preview: reconcile — marking ${name} as applied`)
  try {
    execFileSync('npx', ['prisma', 'migrate', 'resolve', '--applied', name], {
      stdio:   'inherit',
      cwd:     root,
      timeout: 15000,
    })
    console.log(`apply-migration-preview: reconcile OK — ${name}`)
  } catch {
    // Expected on redeployment when migration is already recorded as applied.
    console.warn(`apply-migration-preview: reconcile WARN — ${name} (already applied or non-fatal)`)
  }
}

// ── Deploy remaining transactional migrations ─────────────────────────────
// Uses DIRECT_URL (Supabase Session pooler). Wraps in try/catch to surface
// an actionable error when the preview database is unreachable (e.g. a free-tier
// Supabase project that has been auto-paused after inactivity). The build still
// fails non-zero so migration errors are never silent.
console.log('apply-migration-preview: deploy — running prisma migrate deploy')
try {
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    stdio:   'inherit',
    cwd:     root,
    timeout: 90000,
  })
  console.log('apply-migration-preview: deploy OK')
} catch (err) {
  console.error('')
  console.error('apply-migration-preview: prisma migrate deploy FAILED')
  console.error('')
  console.error('Common cause: the preview database is unreachable.')
  console.error('  • Supabase free-tier projects auto-pause after 7+ days of inactivity.')
  console.error('    Visit https://supabase.com/dashboard, resume the project, then re-deploy.')
  console.error('  • Verify DIRECT_URL and DATABASE_URL in Vercel Preview env vars are current.')
  console.error('  • For branches with no schema changes, set MIGRATE_PREVIEW_SKIP=true as a')
  console.error('    branch-scoped Vercel Preview env var to skip migrations explicitly.')
  console.error('')
  process.exit(1)
}
