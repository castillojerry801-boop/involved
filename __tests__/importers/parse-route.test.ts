import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}))

import { createClient } from '@/lib/supabase/server'
import { POST } from '../../app/api/training/import/parse/route'
import { NextRequest } from 'next/server'
import { readFileSync } from 'fs'
import { join } from 'path'

const mockCreateClient = vi.mocked(createClient)

function makeAuth(userId = 'user-1') {
  mockCreateClient.mockResolvedValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: userId } } }) },
  } as never)
}

function makeRequest(fields: Record<string, string | File>) {
  const formData = new FormData()
  for (const [k, v] of Object.entries(fields)) formData.append(k, v)
  return new NextRequest('http://localhost/api/training/import/parse', {
    method: 'POST',
    body: formData,
  })
}

const fixturesDir = join(__dirname, 'fixtures')
const hevyCsv  = readFileSync(join(fixturesDir, 'hevy-sample.csv'), 'utf8')
const strongCsv = readFileSync(join(fixturesDir, 'strong-sample.csv'), 'utf8')

function csvFile(content: string, name = 'export.csv'): File {
  return new File([content], name, { type: 'text/csv' })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('POST /api/training/import/parse — auth', () => {
  it('returns 401 when unauthenticated', async () => {
    mockCreateClient.mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
    } as never)
    const res = await POST(makeRequest({ file: csvFile(hevyCsv), format: 'hevy', weightUnit: 'kg', timezone: 'UTC' }))
    expect(res.status).toBe(401)
  })
})

describe('POST /api/training/import/parse — validation', () => {
  it('returns 400 for missing file', async () => {
    makeAuth()
    const res = await POST(makeRequest({ format: 'hevy', weightUnit: 'kg', timezone: 'UTC' }))
    expect(res.status).toBe(400)
  })

  it('returns 400 for invalid format', async () => {
    makeAuth()
    const res = await POST(makeRequest({ file: csvFile(hevyCsv), format: 'garmin', weightUnit: 'kg', timezone: 'UTC' }))
    expect(res.status).toBe(400)
  })

  it('returns 400 for invalid weightUnit', async () => {
    makeAuth()
    const res = await POST(makeRequest({ file: csvFile(hevyCsv), format: 'hevy', weightUnit: 'stones', timezone: 'UTC' }))
    expect(res.status).toBe(400)
  })

  it('returns 400 for invalid timezone', async () => {
    makeAuth()
    const res = await POST(makeRequest({ file: csvFile(hevyCsv), format: 'hevy', weightUnit: 'kg', timezone: 'Mars/Olympus_Mons' }))
    expect(res.status).toBe(400)
  })

  it('returns 422 for binary file (null bytes)', async () => {
    makeAuth()
    const binaryContent = 'a,b\n\0\0\0\0'
    const res = await POST(makeRequest({ file: csvFile(binaryContent), format: 'hevy', weightUnit: 'kg', timezone: 'UTC' }))
    expect(res.status).toBe(422)
  })
})

describe('POST /api/training/import/parse — successful parse', () => {
  it('returns workout count and exercise names for Hevy CSV', async () => {
    makeAuth()
    const res = await POST(makeRequest({
      file: csvFile(hevyCsv),
      format: 'hevy',
      weightUnit: 'kg',
      timezone: 'UTC',
    }))
    expect(res.status).toBe(200)
    const data = await res.json() as {
      format: string
      workoutCount: number
      exerciseNames: string[]
      sample: unknown[]
      warnings: string[]
      errors: string[]
    }
    expect(data.format).toBe('hevy')
    expect(data.workoutCount).toBeGreaterThan(0)
    expect(Array.isArray(data.exerciseNames)).toBe(true)
    expect(data.exerciseNames.length).toBeGreaterThan(0)
    expect(data.sample.length).toBeGreaterThan(0)
    expect(data.errors).toHaveLength(0)
  })

  it('returns workout count for Strong CSV', async () => {
    makeAuth()
    const res = await POST(makeRequest({
      file: csvFile(strongCsv),
      format: 'strong',
      weightUnit: 'lbs',
      timezone: 'UTC',
    }))
    expect(res.status).toBe(200)
    const data = await res.json() as { workoutCount: number }
    expect(data.workoutCount).toBeGreaterThan(0)
  })

  it('returns format errors for malformed CSV', async () => {
    makeAuth()
    const badCsv = 'Wrong,Headers\n2025-01-01,foo'
    const res = await POST(makeRequest({
      file: csvFile(badCsv),
      format: 'hevy',
      weightUnit: 'kg',
      timezone: 'UTC',
    }))
    expect(res.status).toBe(200)
    const data = await res.json() as { errors: string[] }
    expect(data.errors.length).toBeGreaterThan(0)
  })
})
