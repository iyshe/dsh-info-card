import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DOCK_INSET,
  EDGE_ARM,
  EDGE_RELEASE,
  EDGE_ZONE,
  clampFreeCoordinate,
  dockStateOf,
  edgeDistance,
  edgeDockStyle,
  resolveDock,
  sidesInDockRange,
} from '../src/client/app/docking.ts'

const frame = { left: 0, top: 0, right: 1000, bottom: 800 }

function card(left, top, width = 100, height = 50) {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  }
}

test('a border entering the narrow frame-edge zone snaps only the matched axis to the 16px inset', () => {
  assert.equal(DOCK_INSET, 16)

  const left = resolveDock({ frame, card: card(4, 100) })
  assert.equal(left.horizontal, 'left')
  assert.equal(left.vertical, null)
  assert.equal(left.left, 16)
  assert.equal(left.top, 100, 'the free axis keeps the dragged coordinate')

  const right = resolveDock({ frame, card: card(896, 100) })
  assert.equal(right.horizontal, 'right')
  assert.equal(right.vertical, null)
  assert.equal(right.left, 884)
  assert.equal(right.top, 100)

  const top = resolveDock({ frame, card: card(200, 20), topClearance: 16 })
  assert.equal(top.horizontal, null)
  assert.equal(top.vertical, 'top')
  assert.equal(top.left, 200)
  assert.equal(top.top, 32)

  const bottom = resolveDock({ frame, card: card(200, 750) })
  assert.equal(bottom.horizontal, null)
  assert.equal(bottom.vertical, 'bottom')
  assert.equal(bottom.left, 200)
  assert.equal(bottom.top, 734)
})

test('both axes snap into a corner and unsnapped cards stay free', () => {
  const corner = resolveDock({ frame, card: card(896, 746) })
  assert.deepEqual(
    { horizontal: corner.horizontal, vertical: corner.vertical, left: corner.left, top: corner.top, snapped: corner.snapped },
    { horizontal: 'right', vertical: 'bottom', left: 884, top: 734, snapped: true },
  )

  const free = resolveDock({ frame, card: card(400, 300) })
  assert.deepEqual(
    { horizontal: free.horizontal, vertical: free.vertical, left: free.left, top: free.top, snapped: free.snapped },
    { horizontal: null, vertical: null, left: 400, top: 300, snapped: false },
  )
})

test('the top edge also respects the title-bar clearance', () => {
  const withClearance = resolveDock({ frame, card: card(200, 20), topClearance: 16 })
  assert.equal(withClearance.vertical, 'top')
  assert.equal(withClearance.top, 32)

  const withoutClearance = resolveDock({ frame, card: card(200, 4) })
  assert.equal(withoutClearance.vertical, 'top')
  assert.equal(withoutClearance.top, 16)
})

test('two opposite edges within range choose the closer side and break ties deterministically', () => {
  const closerRight = resolveDock({ frame, card: card(6, 100, 990) })
  assert.equal(closerRight.horizontal, 'right')
  assert.equal(closerRight.left, -6)

  const tie = resolveDock({ frame, card: card(5, 100, 990) })
  assert.equal(tie.horizontal, 'left')

  const priorTie = resolveDock({
    frame,
    card: card(5, 100, 990),
    state: { horizontal: 'right', vertical: null },
  })
  assert.equal(priorTie.horizontal, 'right', 'the already docked side wins an exact tie')
})

test('the dock line triggers a snap and a docked axis releases after 10px of inward travel', () => {
  assert.equal(EDGE_ZONE, 8)
  assert.equal(EDGE_RELEASE, 10)

  const attach = resolveDock({ frame, card: card(1000 - DOCK_INSET - 100, 100) })
  assert.equal(attach.horizontal, 'right')
  assert.equal(attach.left, 884)

  const tooFar = resolveDock({ frame, card: card(1000 - (DOCK_INSET + 1) - 100, 100) })
  assert.equal(tooFar.horizontal, null)

  const justOutside = resolveDock({ frame, card: card(1000 + 4 - 100, 100) })
  assert.equal(justOutside.horizontal, 'right', 'a border that crosses the frame edge is still caught')

  const overshot = resolveDock({ frame, card: card(1000 + 50, 100) })
  assert.equal(overshot.horizontal, 'right', 'a fast drag past the edge still resolves the dock')

  const keep = resolveDock({
    frame,
    card: card(1000 - 26 - 100, 100),
    state: { horizontal: 'right', vertical: null },
  })
  assert.equal(keep.horizontal, 'right')

  const release = resolveDock({
    frame,
    card: card(1000 - 27 - 100, 100),
    state: { horizontal: 'right', vertical: null },
  })
  assert.equal(release.horizontal, null)
})

test('a drag inherits only a single-edge anchor, never a corner or slot', () => {
  assert.deepEqual(dockStateOf({ kind: 'floating', zone: 'top-left' }), { horizontal: null, vertical: null })
  assert.deepEqual(dockStateOf({ kind: 'floating', zone: 'bottom-right' }), { horizontal: null, vertical: null })
  assert.deepEqual(dockStateOf({ kind: 'edge', edge: 'right', y: 100 }), { horizontal: 'right', vertical: null })
  assert.deepEqual(dockStateOf({ kind: 'edge', edge: 'top', x: 100 }), { horizontal: null, vertical: 'top' })
  assert.deepEqual(dockStateOf({ kind: 'free', x: 1, y: 2 }), { horizontal: null, vertical: null })
  assert.deepEqual(dockStateOf({ kind: 'slot', slot: 'shell.bottom' }), { horizontal: null, vertical: null })
  assert.deepEqual(dockStateOf({ kind: 'edge', edge: 'center' }), { horizontal: null, vertical: null })
})

test('the free axis is clamped to the visible frame and the safe top edge', () => {
  const clamp = (edge, value, frameRect = frame, width = 100, height = 50) => clampFreeCoordinate({
    edge,
    frame: frameRect,
    cardWidth: width,
    cardHeight: height,
    topClearance: 16,
    value,
  })
  assert.equal(clamp('right', -100), 16)
  assert.equal(clamp('left', 1000), 750)
  assert.equal(clamp('bottom', -100), 0)
  assert.equal(clamp('top', 1000), 900)
  assert.equal(clamp('right', 200, { left: 0, top: 0, right: 1000, bottom: 40 }, 100, 50), 16, 'a viewport too small for the card keeps the safe top')
})

test('single-edge styles use the 16px inset and clamp the free axis when measured', () => {
  assert.deepEqual(edgeDockStyle({ edge: 'right', value: 200 }), { right: 16, top: 200 })
  assert.deepEqual(edgeDockStyle({ edge: 'left', value: 200 }), { left: 16, top: 200 })
  assert.deepEqual(edgeDockStyle({ edge: 'bottom', value: 300 }), { bottom: 16, left: 300 })
  assert.deepEqual(edgeDockStyle({ edge: 'top', value: 300 }), {
    top: 'calc(var(--dsh-frame-top-clearance, 0px) + 16px)',
    left: 300,
  })
  assert.deepEqual(
    edgeDockStyle({
      edge: 'right',
      value: 1000,
      frame,
      cardWidth: 100,
      cardHeight: 50,
      topClearance: 16,
    }),
    { right: 16, top: 750 },
  )
  assert.deepEqual(
    edgeDockStyle({
      edge: 'bottom',
      value: 1000,
      frame,
      cardWidth: 100,
      cardHeight: 50,
      topClearance: 16,
    }),
    { bottom: 16, left: 900 },
  )
})

test('entering a new edge releases a perpendicular edge that is only being held', () => {
  const enteringRight = resolveDock({
    frame,
    card: card(896, 20),
    state: { horizontal: null, vertical: 'top' },
  })
  assert.equal(enteringRight.horizontal, 'right')
  assert.equal(enteringRight.vertical, null)
  assert.equal(enteringRight.top, 20)

  const enteringTop = resolveDock({
    frame,
    card: card(880, 4),
    state: { horizontal: 'right', vertical: null },
  })
  assert.equal(enteringTop.horizontal, null)
  assert.equal(enteringTop.vertical, 'top')
  assert.equal(enteringTop.left, 880)
})

test('an axis that starts inside the dock range is blocked until it leaves', () => {
  assert.deepEqual(sidesInDockRange({ frame, card: card(896, 4) }), ['right', 'top'])
  assert.deepEqual(sidesInDockRange({ frame, card: card(300, 300) }), [])
  const blocked = resolveDock({
    frame,
    card: card(896, 100),
    blocked: ['right'],
  })
  assert.equal(blocked.horizontal, null)
})

test('signed edge distances and the 16px dock line trigger are shared by all four sides', () => {
  assert.equal(EDGE_ARM, 4)
  assert.equal(edgeDistance('left', { frame, card: card(8, 100) }), 8)
  assert.equal(edgeDistance('top', { frame, card: card(100, 8) }), 8)
  assert.equal(edgeDistance('right', { frame, card: card(908, 100) }), -8, 'crossing the edge stays negative')
  assert.equal(edgeDistance('bottom', { frame, card: card(200, 750) }), 0)

  assert.equal(resolveDock({ frame, card: card(16, 100) }).horizontal, 'left')
  assert.equal(resolveDock({ frame, card: card(17, 100) }).horizontal, null)
  assert.equal(resolveDock({ frame, card: card(1000 - 17 - 100, 100) }).horizontal, null)
  assert.equal(resolveDock({ frame, card: card(200, 32), topClearance: 16 }).vertical, 'top')
  assert.equal(resolveDock({ frame, card: card(200, 33), topClearance: 16 }).vertical, null)
  assert.equal(resolveDock({ frame, card: card(200, 734) }).vertical, 'bottom')
  assert.equal(resolveDock({ frame, card: card(200, 733) }).vertical, null)
})
