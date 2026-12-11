/** Left-nav page frame: the host-shaped centred column around the builder. */
import * as React from 'react';
import { Boundary } from '../../components/Boundary/index.tsx';
import { BuilderSection } from '../BuilderPage/index.tsx';
import css from './index.module.css';

export function PanelPage({
  ctx,
  store
}) {
  return <Boundary><div className={css.page}><div className={css.scroll}><div className={css.col}><BuilderSection ctx={ctx} store={store} /></div></div></div></Boundary>;
}