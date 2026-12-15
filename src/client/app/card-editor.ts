/** Pure row/cell editing helpers for the card editor (no React, no DOM). */
import { cellDisplayLabel } from './cards.ts'

export const MAX_ROWS = 4
export const MAX_CELLS_PER_ROW = 4
export const MAX_CELLS = 8

export type CellLayout = 'inline' | 'stacked'
export type Cell = { metric?: string, label?: string, contentLayout?: CellLayout }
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
    ? { cells: row.cells.map((cell, position) => position === cellIndex ? { ...cell, metric } : cell) }
    : row)
}

/** Store the raw input while editing; blank values are dropped on save. */
export function setCellLabel(rows: Row[], rowIndex: number, cellIndex: number, label: string): Row[] {
  return rows.map((row, index) => index === rowIndex
    ? {
        cells: row.cells.map((cell, position) => {
          if (position !== cellIndex) return cell
          if (label === '') {
            const { label: _cleared, ...rest } = cell
            return rest
          }
          return { ...cell, label }
        }),
      }
    : row)
}

/**
 * Set one cell's content layout. `inline` is the default, so it clears the
 * field instead of writing a value that means "nothing special".
 */
export function setCellLayout(rows: Row[], rowIndex: number, cellIndex: number, layout: CellLayout | undefined): Row[] {
  return rows.map((row, index) => index === rowIndex
    ? {
        cells: row.cells.map((cell, position) => {
          if (position !== cellIndex) return cell
          if (layout === 'stacked') return { ...cell, contentLayout: 'stacked' }
          const { contentLayout: _cleared, ...rest } = cell
          return rest
        }),
      }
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
  return rows.map(row => ({
    cells: row.cells.map(cell => {
      const next: Cell = { metric: cell.metric }
      const label = cellDisplayLabel(cell)
      if (label !== undefined) {
        next.label = label
      }
      if (cell.contentLayout === 'inline' || cell.contentLayout === 'stacked') {
        next.contentLayout = cell.contentLayout
      }
      return next
    }),
  }))
}
