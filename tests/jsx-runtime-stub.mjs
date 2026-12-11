/** Minimal react/jsx-runtime surface for shallow render tests. */
export function jsx(type, props, key) {
  return { type, props: props ?? {}, key }
}
export const jsxs = jsx
export const jsxDEV = jsx
export const Fragment = Symbol('Fragment')
export default { jsx, jsxs, jsxDEV, Fragment }