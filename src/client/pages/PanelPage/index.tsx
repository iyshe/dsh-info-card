/** Left-nav page frame: the host-shaped centred column around the builder. */
import * as React from 'react';
import { useEffect, useRef } from 'react';
import { ARCO_SCOPE, ARCO_SCOPE_ATTRIBUTE, registerArcoScope } from '../../app/arco-theme.ts';
import { Boundary } from '../../components/Boundary/index.tsx';
import { BuilderSection } from '../BuilderPage/index.tsx';
import css from './index.module.css';

export function PanelPage({
  ctx,
  store
}) {
  const pageRef = useRef(null);
  useEffect(() => {
    if (pageRef.current === null) return undefined;
    return registerArcoScope(pageRef.current);
  }, []);
  return <Boundary><div ref={pageRef} className={`${ARCO_SCOPE} ${css.page}`} {...{
        [ARCO_SCOPE_ATTRIBUTE]: ''
      }}><div className={css.scroll}><div className={css.col}><BuilderSection ctx={ctx} store={store} /></div></div></div></Boundary>;
}
