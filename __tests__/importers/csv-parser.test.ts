import { describe, it, expect, beforeEach, vi } from 'vitest'
import { parseCsv, parseFloatField, parseIntField, CsvParseError } from '../../lib/importers/csv-parser'

describe('parseCsv', () => {
  it('parses simple CSV', () => {
    const { rows } = parseCsv('a,b,c\n1,2,3\n4,5,6', 1000)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toEqual({ a: '1', b: '2', c: '3' })
  })

  it('handles CRLF line endings', () => {
    const { rows } = parseCsv('a,b\r\n1,2\r\n3,4', 1000)
    expect(rows).toHaveLength(2)
  })

  it('strips UTF-8 BOM', () => {
    const { rows } = parseCsv('﻿a,b\n1,2', 1000)
    expect(rows[0]).toHaveProperty('a')
  })

  it('handles quoted fields with commas', () => {
    const { rows } = parseCsv('a,b\n"hello, world",2', 1000)
    expect(rows[0].a).toBe('hello, world')
  })

  it('handles escaped double quotes inside quoted field', () => {
    const { rows } = parseCsv('a\n"say ""hello"""', 1000)
    expect(rows[0].a).toBe('say "hello"')
  })

  it('skips blank lines', () => {
    const { rows } = parseCsv('a\n1\n\n2', 1000)
    expect(rows).toHaveLength(2)
  })

  it('throws CsvParseError when row cap exceeded', () => {
    const csv = 'a\n' + Array(101).fill('x').join('\n')
    expect(() => parseCsv(csv, 100)).toThrow(CsvParseError)
  })

  it('trims header names', () => {
    const { rows } = parseCsv(' a , b \n1,2', 1000)
    expect(rows[0]).toHaveProperty('a')
    expect(rows[0]).toHaveProperty('b')
  })

  it('handles empty fields', () => {
    const { rows } = parseCsv('a,b,c\n1,,3', 1000)
    expect(rows[0].b).toBe('')
  })

  it('handles embedded newlines in quoted fields (RFC 4180 §2.6)', () => {
    const csv = 'a,b\n"line one\nline two",2'
    const { rows } = parseCsv(csv, 1000)
    expect(rows).toHaveLength(1)
    expect(rows[0].a).toBe('line one\nline two')
    expect(rows[0].b).toBe('2')
  })

  it('handles embedded CRLF in quoted fields', () => {
    const csv = 'a,b\r\n"hello\r\nworld",end\r\n'
    const { rows } = parseCsv(csv, 1000)
    expect(rows).toHaveLength(1)
    expect(rows[0].a).toBe('hello\nworld')
  })

  it('warns on replacement characters (encoding issue)', () => {
    const { warnings } = parseCsv('a\n�', 1000)
    expect(warnings.length).toBeGreaterThan(0)
    expect(warnings[0]).toMatch(/utf-8/i)
  })
})

describe('parseFloatField', () => {
  it('parses valid float', () => {
    const w: string[] = []
    expect(parseFloatField('3.14', 'x', w, 1)).toBeCloseTo(3.14)
    expect(w).toHaveLength(0)
  })

  it('returns undefined for empty string', () => {
    expect(parseFloatField('', 'x', [], 1)).toBeUndefined()
  })

  it('returns undefined and warns for non-numeric', () => {
    const w: string[] = []
    expect(parseFloatField('abc', 'x', w, 1)).toBeUndefined()
    expect(w).toHaveLength(1)
  })
})

describe('parseIntField', () => {
  it('parses valid integer', () => {
    expect(parseIntField('42', 'x', [], 1)).toBe(42)
  })

  it('returns undefined for empty string', () => {
    expect(parseIntField('', 'x', [], 1)).toBeUndefined()
  })

  it('returns undefined and warns for non-integer', () => {
    const w: string[] = []
    expect(parseIntField('abc', 'x', w, 1)).toBeUndefined()
    expect(w).toHaveLength(1)
  })
})
