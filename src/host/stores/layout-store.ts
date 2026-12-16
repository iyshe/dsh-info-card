/** Durable card layout with an optimistic-concurrency revision. */
import { join } from 'node:path'
import { quarantine, readJsonFile, writeJsonFile } from '../core/atomic.ts'
import { normalizeCard } from '../core/cards.ts'
import { validateLayout, ZONES } from '../core/validate.ts'

export function defaultZones() {
  return {
    'top-left': { offsetX: 16, offsetY: 16 },
    'top-right': { offsetX: 16, offsetY: 16 },
    'bottom-left': { offsetX: 16, offsetY: 16 },
    'bottom-right': { offsetX: 16, offsetY: 16 },
    'composer-dock': { offsetX: 16, offsetY: 16 },
  }
}

export function defaultLayout() {
  return { version: 2, revision: 1, zones: defaultZones(), cards: [], seeded: false }
}

export class LayoutStore {
  dir: string
  file: string
  state: any
  corruptPath: string | undefined

  /** @param {string} dir - data directory. */
  constructor(dir: string) {
    this.dir = dir
    this.file = join(dir, 'layout.json')
    this.state = undefined
    this.corruptPath = undefined
  }

  load() {
    if (this.state !== undefined) return this.state
    const result = readJsonFile(this.file)
    if (result.missing === true) {
      this.state = defaultLayout()
      return this.state
    }
    if (result.error !== undefined) {
      this.corruptPath = result.corruptPath
      this.state = defaultLayout()
      return this.state
    }
    const checked = validateLayout(result.value)
    if (!checked.ok) {
      this.corruptPath = quarantine(this.file)
      this.state = defaultLayout()
      return this.state
    }
    const zones = defaultZones()
    for (const zone of ZONES) {
      if (result.value.zones[zone] !== undefined) {
        zones[zone] = {
          offsetX: result.value.zones[zone].offsetX ?? 16,
          offsetY: result.value.zones[zone].offsetY ?? 16,
        }
      }
    }
    this.state = {
      version: 2,
      revision: Number.isInteger(result.value.revision) ? result.value.revision : 1,
      zones,
      cards: result.value.cards.map(normalizeCard),
      seeded: result.value.seeded === true,
    }
    return this.state
  }

  /** @param {Record<string, any>} card */
  seed(card) {
    const current = this.load()
    if (current.seeded === true || current.cards.length > 0) return false
    const next = {
      version: 2,
      revision: current.revision + 1,
      zones: current.zones,
      cards: [...current.cards, normalizeCard(card)],
      seeded: true,
    }
    writeJsonFile(this.file, next)
    this.state = next
    return true
  }

  /**
   * Save a whole layout against the revision the client last read.
   * @param {number} expectedRevision - revision the client mutated.
   * @param {unknown} layout - candidate layout.
   * @returns {{ok: true, layout: object}|{conflict: true, layout: object}}
   */
  save(expectedRevision: number, layout: any) {
    const current = this.load()
    if (expectedRevision !== current.revision) return { conflict: true, layout: current }
    const checked: any = validateLayout(layout)
    if (!checked.ok) {
      const error: any = new Error(checked.error.message)
      error.code = checked.error.code
      error.field = checked.error.field
      throw error
    }
    const next = {
      version: 2,
      revision: current.revision + 1,
      zones: checked.layout.zones,
      cards: checked.layout.cards.map(normalizeCard),
      seeded: current.seeded === true,
    }
    writeJsonFile(this.file, next)
    this.state = next
    return { ok: true, layout: next }
  }

  /**
   * Rewrite cards in place, persisting once. The mapper returns the same
   * object to leave a card untouched; a new object bumps the revision.
   * @param {(card: Record<string, any>) => Record<string, any>} mapper
   * @returns {string[]} touched card ids.
   */
  mapCards(mapper) {
    const current = this.load()
    const touched = []
    const cards = current.cards.map(card => {
      const mapped = mapper(card)
      if (mapped !== card) touched.push(card.id)
      return mapped
    })
    if (touched.length === 0) return []
    const next = { ...current, revision: current.revision + 1, cards }
    writeJsonFile(this.file, next)
    this.state = next
    return touched
  }
}
