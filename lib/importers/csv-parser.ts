/**
 * RFC 4180-compliant CSV parser.
 * Handles: UTF-8 BOM, CRLF/LF, quoted fields with embedded commas and
 * escaped double-quotes ("" inside quoted field), empty fields.
 */

export interface CsvRow {
  [key: string]: string
}

export interface CsvParseResult {
  rows: CsvRow[]
  rowCount: number   // total data rows parsed (excluding header)
}

export class CsvParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CsvParseError'
  }
}

/** Split a raw CSV line into fields, respecting RFC 4180 quoting. */
function splitLine(line: string): string[] {
  const fields: string[] = []
  let i = 0

  while (i <= line.length) {
    if (i === line.length) {
      // Trailing comma on the line — add the implicit empty field
      if (fields.length > 0 && line[line.length - 1] === ',') fields.push('')
      break
    }

    if (line[i] === '"') {
      // Quoted field
      i++
      let value = ''
      while (i < line.length) {
        if (line[i] === '"') {
          if (line[i + 1] === '"') {
            value += '"'
            i += 2
          } else {
            i++
            break
          }
        } else {
          value += line[i]
          i++
        }
      }
      fields.push(value)
      // Skip comma after closing quote
      if (line[i] === ',') i++
    } else {
      // Unquoted field — read until comma or end
      const start = i
      while (i < line.length && line[i] !== ',') i++
      fields.push(line.slice(start, i))
      if (line[i] === ',') {
        i++
      } else {
        break  // end of line — no trailing implicit empty field
      }
    }
  }

  return fields
}

/**
 * Parse CSV text into rows keyed by header names.
 * @param maxRows  Throws CsvParseError if data row count exceeds this limit.
 */
export function parseCsv(text: string, maxRows: number): CsvParseResult {
  // Strip UTF-8 BOM
  const clean = text.startsWith('﻿') ? text.slice(1) : text

  // Normalise line endings
  const lines = clean.split('\r\n').join('\n').split('\n')

  if (lines.length === 0 || !lines[0].trim()) {
    throw new CsvParseError('CSV file is empty or has no header row.')
  }

  const headers = splitLine(lines[0]).map(h => h.trim())
  const rows: CsvRow[] = []
  let rowCount = 0

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) continue   // skip blank separator rows

    rowCount++
    if (rowCount > maxRows) {
      throw new CsvParseError(
        `File exceeds the maximum of ${maxRows.toLocaleString()} data rows.`
      )
    }

    const fields = splitLine(line)
    const row: CsvRow = {}
    for (let j = 0; j < headers.length; j++) {
      row[headers[j]] = (fields[j] ?? '').trim()
    }
    rows.push(row)
  }

  return { rows, rowCount }
}

/** Return undefined (and accumulate a warning) for an invalid float field. */
export function parseFloatField(
  value: string,
  fieldName: string,
  warnings: string[],
  rowIndex: number,
): number | undefined {
  if (!value) return undefined
  const n = Number(value)
  if (!Number.isFinite(n)) {
    warnings.push(`Row ${rowIndex}: invalid numeric value for "${fieldName}" ("${value}") — ignored.`)
    return undefined
  }
  return n
}

/** Return undefined for an invalid integer field. */
export function parseIntField(
  value: string,
  fieldName: string,
  warnings: string[],
  rowIndex: number,
): number | undefined {
  if (!value) return undefined
  const n = parseInt(value, 10)
  if (isNaN(n) || !Number.isFinite(n)) {
    warnings.push(`Row ${rowIndex}: invalid integer for "${fieldName}" ("${value}") — ignored.`)
    return undefined
  }
  return n
}
