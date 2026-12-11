/** Stand-in for `react-dom` in shallow render tests: portals render in place. */
export function createPortal(node) {
  return node
}

export default { createPortal }