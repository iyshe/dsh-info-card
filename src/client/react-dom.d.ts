/**
 * `react-dom` is provided by the host module loader and externalized by the
 * build; only the portal helper the card menu needs is declared here because
 * the plugin deliberately has no runtime dependency on the package.
 */
declare module 'react-dom' {
  export function createPortal(children: any, container: any, key?: any): any
}