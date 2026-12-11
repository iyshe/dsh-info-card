/** Minimal React surface for import-time/shallow render tests (no DOM, no real rendering). */
export function createElement(type, props, ...children) {
  return { type, props: props ?? {}, children }
}

export const Fragment = Symbol('Fragment')

export class Component {
  constructor(props) {
    this.props = props
    this.state = {}
  }
  setState(patch) { this.state = { ...this.state, ...patch } }
  static getDerivedStateFromError(error) { return { error } }
}

export function useState(initial) {
  return [typeof initial === 'function' ? initial() : initial, () => {}]
}
export function useEffect() {}
export function useLayoutEffect() {}
export function useRef(initial) { return { current: initial === undefined ? null : initial } }
export function useMemo(factory) { return factory() }
export function useCallback(callback) { return callback }
export function useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() }
export function createPortal(node) { return node }

export default { createElement, Fragment, Component, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useSyncExternalStore, createPortal }