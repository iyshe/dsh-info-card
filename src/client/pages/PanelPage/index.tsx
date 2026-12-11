/** Left-nav page frame: the host-shaped centred column around the builder. */
import * as React from 'react';
import { Boundary } from '../../components/Boundary/index.tsx';
import { BuilderSection } from '../BuilderPage/index.tsx';

export function PanelPage({
  ctx,
  store
}) {
  return <Boundary><div className="dsh-ip-page"><div className="dsh-ip-pg-scroll"><div className="dsh-ip-pg-col"><BuilderSection ctx={ctx} store={store} /></div></div></div></Boundary>;
}