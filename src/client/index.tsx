/** Client half of the info card bundle: assembly, slots and the left-nav entry. */
import * as React from 'react';
import { createStore } from './app/store.ts';
import { injectArcoTheme } from './app/arco-theme.ts';
import { PACKAGE, SLOT_KEYS } from './app/constants.ts';
import { makeT } from './app/i18n.ts';
import { injectGlobalStyle } from './app/global-style.ts';
import { ArcoProvider } from './ui/arco.tsx';
import { Boundary } from './components/Boundary/index.tsx';
import { PanelPage } from './pages/PanelPage/index.tsx';
import { InfoPanel } from './components/InfoPanel/index.tsx';
import { SlotEntry } from './components/SlotStrip/index.tsx';
function matchesSubject(subject) {
  const name = subject?.pkg?.name ?? subject?.pkg;
  return (subject?.kind === 'bundle' || subject?.kind === 'row') && name === PACKAGE;
}
function PanelIcon({
  size = 18,
  active = false
}) {
  return <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden style={{
    display: 'block',
    opacity: active ? 1 : 0.75
  }}><path d="M24.16 16.7A7 7 0 1 0 24.16 25.7" fill="none" stroke="currentColor" strokeWidth={3.6} strokeLinecap="round"></path><circle cx="18.8" cy="8.1" r="2.1" fill="currentColor"></circle></svg>;
}
function apply(ctx) {
  const store = createStore(ctx);
  injectGlobalStyle(ctx);
  injectArcoTheme(ctx);
  const navigation = ctx.get?.('pluginNavigation') ?? null;
  const layoutService = ctx.get?.('layout') ?? null;
  store.navigation = navigation;
  store.openBuilder = () => {
    layoutService?.selectPanel?.('info-card');
  };
  store.locale = () => ctx.locale.getSnapshot().active;
  const dispose = store.start();
  ctx.effect(() => dispose, 'info-card: polling');
  const Overlay = () => <Boundary><InfoPanel ctx={ctx} store={store} /></Boundary>;
  const PanelEntry = () => <ArcoProvider><PanelPage ctx={ctx} store={store} /></ArcoProvider>;
  for (const slot of SLOT_KEYS) {
    ctx.slots.inject(slot, () => {
      store.setSlotLive(slot, true);
      const Entry = slot === 'sidebar.footer.action' ? props => <Boundary><SlotEntry ctx={ctx} store={store} slot={slot} wide={props?.wide !== false} /></Boundary> : () => <Boundary><SlotEntry ctx={ctx} store={store} slot={slot} wide /></Boundary>;
      const dispose = ctx.slots.register(slot === 'shell.bottom' ? {
        name: slot,
        order: 40
      } : {
        name: slot,
        id: 'info-card',
        order: 40
      }, Entry);
      return () => {
        store.setSlotLive(slot, false);
        dispose();
      };
    });
  }
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: 'info-card',
    order: 1,
    label: () => makeT(ctx.locale.getSnapshot().active)('panelTitle')
  }, PanelIcon));
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: 'info-card'
  }, PanelEntry));
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'info-card',
    order: 30
  }, Overlay));
}
export const inject = ['slots', 'locale', 'theme'];
export { apply };
