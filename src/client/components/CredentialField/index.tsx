/** Credential write/describe control used by the custom HTTP metric editor. */
import * as React from 'react';
import { useState, useEffect } from 'react';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';
export function CredentialField({
  ctx,
  refName,
  t
}) {
  const [info, setInfo] = useState(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const credentials = ctx.get?.('remote')?.credentials;
  useEffect(() => {
    let live = true;
    if (!credentials || !refName) {
      setInfo(null);
      return () => {
        live = false;
      };
    }
    credentials.describe([refName]).then(result => {
      if (!live) return;
      setInfo(result?.ok ? result.value?.[refName] ?? null : null);
    }, () => {
      if (live) setInfo(null);
    });
    return () => {
      live = false;
    };
  }, [credentials, refName]);
  if (!refName) return <div className={kit.hint}>{t('authRef')}</div>;
  return <div className={kit.inline} style={{
    gap: 6,
    flexWrap: 'wrap'
  }}><span className={kit.hint}>{info?.configured === true ? `${t('configured')}${info.masked ? ` ${info.masked}` : ''}` : t('notConfigured')}</span>{credentials ? <input className={css.input} type="password" value={value} placeholder={t('credentials')} style={{
      width: 160
    }} onChange={event => setValue(event.target.value)} /> : <span className={kit.hint}>credentials service unavailable</span>}{credentials ? <button type="button" className={kit.btn} onClick={async () => {
      try {
        const written = await credentials.set(refName, value);
        if (written?.ok === false) throw new Error(written.error?.message ?? 'credential write failed');
        setValue('');
        const result = await credentials.describe([refName]);
        setInfo(result?.ok ? result.value?.[refName] ?? null : null);
        setError(null);
      } catch (writeError) {
        setError(writeError);
      }
    }}>{t('saveKey')}</button> : null}{error ? <span className={css.error}>{error.message ?? 'failed'}</span> : null}</div>;
}
