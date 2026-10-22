// CSV export helpers. Pure so the formula neutralisation is unit-tested.

/** Spreadsheet apps run cells that start with these characters as formulas. */
const FORMULA_START = /^[=+\-@\t\r]/

export function csvCell(value: unknown): string {
  if (value === undefined || value === null) return ""
  let s = typeof value === "object" ? JSON.stringify(value) : String(value)
  if (FORMULA_START.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function csvLine(values: unknown[]): string {
  return values.map(csvCell).join(",")
}

/** Declared fields first, in schema order, then every other key found in the data, sorted. */
export function columnOrder(declared: string[], rows: Record<string, unknown>[]): string[] {
  const known = new Set(declared)
  const extra = new Set<string>()
  for (const row of rows) for (const key of Object.keys(row)) if (!known.has(key)) extra.add(key)
  return [...declared, ...[...extra].sort()]
}
