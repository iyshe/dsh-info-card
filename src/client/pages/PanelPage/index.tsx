/** Left-nav page shell around the builder. */
import * as React from 'react';
import { useMemo } from 'react';
import { useLocale } from '../../app/hooks.ts';
import { makeT } from '../../app/i18n.ts';
import { Boundary } from '../../components/Boundary/index.tsx';
import { BuilderSection } from '../BuilderPage/index.tsx';
export function PanelPage({
  ctx,
  store
}) {
  const active = useLocale(ctx);
  const t = useMemo(() => makeT(active), [active]);
  return <Boundary><div className="dsh-ip-page"><div className="dsh-ip-pagehead"><div><h2>{t('panelTitle')}</h2><p className="dsh-ip-hint" style={{
            margin: 0
          }}>{t('panelSubtitle')}</p></div></div><BuilderSection ctx={ctx} store={store} full /></div></Boundary>;
}
