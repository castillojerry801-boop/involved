/**
 * RFC 4180-compliant CSV parser.
 * Handles: UTF-8 BOM, CRLF/LF, quoted fields with embedded commas,
 * embedded newlines in quoted fields, escaped double-quotes (""),
 * trailing empty fields, and empty lines.
 */

export interface CsvRow {
  [key: string]: string
}

export interface CsvParseResult {
  rows: CsvRow[]
  rowCount: number   // total data rows parsed (excluding header)
  warnings: string[]
}

export class CsvParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CsvParseError'
  }
}

/**
 * Parse CSV text into rows keyed by header names.
 *
 * Uses a character-level state machine to correctly handle quoted fields
 * that contain embedded newlines (RFC 4180 §2.6).
 *
 * @param maxRows  Throws CsvParseError if data row count exceeds this limit.
 */
export function parseCsv(text: string, maxRows: number): CsvParseResult {
  const warnings: string[] = []

  // Strip UTF-8 BOM (U+FEFF)
  let clean = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text

  // Heuristic: detect possible non-UTF-8 encoding by looking for replacement chars
  if (clean.slice(0, 2000).includes('�')) {
    warnings.push(
      'File may not be UTF-8 encoded. Please re-save your export as UTF-8 before importing.'
    )
  }

  if (!clean.trim()) {
    throw new CsvParseError('CSV file is empty or has no header row.')
  }

  const headers: string[] = []
  const rows: CsvRow[] = []
  let rowCount = 0

  // State machine
  let field = ''
  let currentFields: string[] = []
  let recordIndex = 0   // 0 = header, 1+ = data rows
  let inQuote = false
  let i = 0

  function flush() {
    currentFields.push(field)
    field = ''
  }

  function endRecord() {
    flush()

    // Skip entirely blank records (blank separator lines between sections)
    if (currentFields.every(f => !f.trim())) {
      currentFields = []
      return
    }

    if (recordIndex === 0) {
      // Header row
      for (const h of currentFields) headers.push(h.trim())
    } else {
      rowCount++
      if (rowCount > maxRows) {
        throw new CsvParseError(
          `File exceeds the maximum of ${maxRows.toLocaleString()} data rows.`
        )
      }
      const row: CsvRow = {}
      for (let j = 0; j < headers.length; j++) {
        row[headers[j]] = (currentFields[j] ?? '').trim()
      }
      // Warn once about extra columns beyond the known headers
      if (currentFields.length > headers.length && rowCount === 1) {
        const extras = currentFields.slice(headers.length).map((_, i) => `col${headers.length + i + 1}`)
        warnings.push(`Unexpected extra column(s) ignored: ${extras.join(', ')}.`)
      }
      rows.push(row)
    }

    recordIndex++
    currentFields = []
  }

  while (i < clean.length) {
    const ch = clean[i]

    if (inQuote) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          // RFC 4180 escaped double-quote
          field += '"'
          i += 2
        } else {
          // End of quoted field
          inQuote = false
          i++
        }
      } else if (ch === '\r' && clean[i + 1] === '\n') {
        // CRLF inside quoted field — treat as single newline
        field += '\n'
        i += 2
      } else {
        // All other chars (including bare \n, \r) preserved verbatim inside quotes
        field += ch
        i++
      }
    } else {
      if (ch === '"') {
        inQuote = true
        i++
      } else if (ch === ',') {
        flush()
        i++
      } else if (ch === '\r' && clean[i + 1] === '\n') {
        endRecord()
        i += 2
      } else if (ch === '\n' || ch === '\r') {
        endRecord()
        i++
      } else {
        field += ch
        i++
      }
    }
  }

  // Flush last record for files that don't end with a newline
  if (currentFields.length > 0 || field) {
    endRecord()
  }

  // Detect unterminated quoted field (EOF while still inside a quote)
  if (inQuote) {
    throw new CsvParseError(`Unterminated quoted field starting near row ${recordIndex}.`)
  }

  if (headers.length === 0) {
    throw new CsvParseError('CSV file is empty or has no header row.')
  }

  // Detect duplicate headers
  const headerSet = new Set<string>()
  for (const h of headers) {
    if (headerSet.has(h)) {
      throw new CsvParseError(`Duplicate column name: "${h}". Headers must be unique.`)
    }
    headerSet.add(h)
  }

  return { rows, rowCount, warnings }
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

/** Return undefined for an invalid integer field. Strictly rejects partial matches like "8abc". */
export function parseIntField(
  value: string,
  fieldName: string,
  warnings: string[],
  rowIndex: number,
): number | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  // Strict: only digits (optionally leading minus for negative)
  if (!/^-?\d+$/.test(trimmed)) {
    warnings.push(`Row ${rowIndex}: invalid integer for "${fieldName}" ("${value}") — ignored.`)
    return undefined
  }
  const n = Number(trimmed)
  if (!Number.isFinite(n)) {
    warnings.push(`Row ${rowIndex}: integer out of safe range for "${fieldName}" ("${value}") — ignored.`)
    return undefined
  }
  return n
}
