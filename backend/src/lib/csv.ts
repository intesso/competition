// Writing csv files: cells with a comma, a quote or a line break are quoted; lines end with CR LF (Excel).
export function csvCell (value: unknown): string {
  const s = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv (header: string[], rows: unknown[][]): string {
  return [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

// Reading numbers of csv cells. An empty cell is null. Text that is not a number is an error: as NaN it would be
// stored by PostgreSQL and carried along by every calculation. `where` names the file, row and column.
export function optionalNumber (value: string | undefined | null, where: string): number | null {
  const cell = (value ?? '').trim()
  if (cell === '') return null
  const n = Number(cell)
  if (!Number.isFinite(n)) throw new Error(`${where}: "${cell}" is not a number`)
  return n
}

export function requiredNumber (value: string | undefined | null, where: string): number {
  const n = optionalNumber(value, where)
  if (n === null) throw new Error(`${where}: the number is missing`)
  return n
}

export function optionalInteger (value: string | undefined | null, where: string): number | null {
  const n = optionalNumber(value, where)
  return n === null ? null : Math.trunc(n)
}
