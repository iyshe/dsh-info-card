/** Pure row/cell editing helpers for the card editor (no React, no DOM). */

export const MAX_ROWS = 4
export const MAX_CELLS_PER_ROW = 4
export const MAX_CELLS = 8

export type Cell = { metric?: string }
export type Row = { cells: Cell[] }

export function emptyRow(): Row {
  return { cells: [{ metric: undefined }] }
}

export function totalCells(rows: Row[]): number {
  return rows.reduce((total, row) => total + row.cells.length, 0)
}

export function addRow(rows: Row[]): Row[] {
  if (rows.length >= MAX_ROWS) return rows
  return [...rows, emptyRow()]
}

export function removeRow(rows: Row[], index: number): Row[] {
  const next = rows.filter((_row, position) => position !== index)
  return next.length === 0 ? [emptyRow()] : next
}

export function moveRow(rows: Row[], index: number, delta: number): Row[] {
  const target = index + delta
  if (target < 0 || target >= rows.length) return rows
  const next = [...rows]
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved)
  return next
}

export function addCell(rows: Row[], rowIndex: number): Row[] {
  if (totalCells(rows) >= MAX_CELLS) return rows
  return rows.map((row, index) => index === rowIndex && row.cells.length < MAX_CELLS_PER_ROW
    ? { cells: [...row.cells, { metric: undefined }] }
    : row)
}

export function removeCell(rows: Row[], rowIndex: number, cellIndex: number): Row[] {
  return rows.map((row, index) => index === rowIndex
    ? { cells: row.cells.filter((_cell, position) => position !== cellIndex) }
    : row)
}

export function setCellMetric(rows: Row[], rowIndex: number, cellIndex: number, metric: string | undefined): Row[] {
  return rows.map((row, index) => index === rowIndex
    ? { cells: row.cells.map((cell, position) => position === cellIndex ? { metric } : cell) }
    : row)
}

/** Every row needs a cell, every cell needs a metadata id, and a card needs at least one cell. */
export function isComplete(rows: Row[]): boolean {
  if (rows.length === 0 || rows.length > MAX_ROWS) return false
  const total = totalCells(rows)
  if (total === 0 || total > MAX_CELLS) return false
  return rows.every(row => row.cells.length >= 1
    && row.cells.length <= MAX_CELLS_PER_ROW
    && row.cells.every(cell => typeof cell.metric === 'string' && cell.metric !== ''))
}

export function trimmedRows(rows: Row[]): Row[] {
  return rows.map(row => ({ cells: row.cells.map(cell => ({ metric: cell.metric })) }))
}