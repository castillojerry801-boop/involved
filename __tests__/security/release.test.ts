import { expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'

function files(root: string, suffix: string) {
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter(file => file.endsWith(suffix)).map(file => root + '/' + file)
}

it('requires an MFA check in each admin handler', () => {
  const routes = files('app/api/admin', 'route.ts')
  expect(routes.length).toBeGreaterThan(0)
  for (const route of routes) {
    const handlers = readFileSync(route, 'utf8').split(/export\s+(?:async\s+function|const)\s+(?:GET|POST|PUT|DELETE|PATCH)\b/).slice(1)
    expect(handlers.length, route).toBeGreaterThan(0)
    for (const handler of handlers) expect(handler, route).toContain('await isVerifiedAdmin(user.id)')
  }
})

it('keeps personal photo handlers on private storage', () => {
  for (const name of ['avatar', 'progress-photos']) {
    const routes = files('app/api/profile/' + name, 'route.ts')
    expect(routes.length).toBeGreaterThan(0)
    for (const route of routes) expect(readFileSync(route, 'utf8'), route)
      .not.toMatch(/getPublicUrl\s*\(|public\s*:\s*true|object\/public\//)
  }
})

it('requires RLS alongside new Prisma tables', () => {
  for (const file of files('prisma/migrations', '.sql')) {
    if (!/^prisma\/migrations\/\d{14}/.test(file) || file.slice(18,32) <= '20261212100000') continue
    const sql = readFileSync(file, 'utf8').replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '')
      .replace(/"/g, '').replace(/\bpublic\./gi, '').replace(/\s+/g, ' ').toLowerCase()
    for (const [, table] of sql.matchAll(/create table (?:if not exists )?([\w.]+)/g)) {
      expect(sql.replace(/alter table if exists /g, 'alter table '), file)
        .toContain('alter table ' + table + ' enable row level security')
    }
  }
})
