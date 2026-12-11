/** React bindings for the shared client store and locale. */
import { useCallback, useSyncExternalStore } from 'react'

export function useStore(store: any): any {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

export function useLocale(ctx: any): any {
  const locale = ctx.locale
  const subscribe = useCallback(listener => locale.subscribe(listener), [locale])
  const getSnapshot = useCallback(() => locale.getSnapshot(), [locale])
  return useSyncExternalStore(subscribe, getSnapshot).active
}
