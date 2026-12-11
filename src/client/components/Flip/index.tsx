/**
 * FLIP helper for live sorting: after a reorder commits to the DOM, cards that
 * moved are animated from their previous position to the new one. Only order
 * changes trigger it, so the per-second snapshot refresh never replays motion.
 */
import { useLayoutEffect, useRef } from 'react'

const DURATION = 160
const EASING = 'cubic-bezier(.2,.7,.3,1)'

function reducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function useFlip(containerRef: any, ids: string[], skipId?: string): void {
  const previous = useRef(new Map<string, any>())
  const signature = ids.join('|')
  useLayoutEffect(() => {
    const container = containerRef.current
    if (container === null || container === undefined) return
    const nodes = new Map<string, any>()
    const next = new Map<string, any>()
    for (const element of container.querySelectorAll('[data-info-card]')) {
      const id = element.getAttribute('data-info-card')
      if (id === null) continue
      nodes.set(id, element)
      next.set(id, element.getBoundingClientRect())
    }
    const animate = !reducedMotion() && typeof Element !== 'undefined'
    for (const [id, rect] of next) {
      const before = previous.current.get(id)
      if (before === undefined || id === skipId) continue
      const dx = before.left - rect.left
      const dy = before.top - rect.top
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
      const element = nodes.get(id)
      if (!animate || typeof element?.animate !== 'function') continue
      element.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
        { duration: DURATION, easing: EASING },
      )
    }
    previous.current = next
  }, [signature, skipId])
}