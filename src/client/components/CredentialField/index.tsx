/** Credential write/describe control used by the platform editor; secrets never leave the Host. */
import * as React from 'react';
import { useEffect, useState } from 'react';
import { Button, Input } from '../../ui/arco.tsx';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';
export function CredentialField({
  store,
  refName,
  t
}) {
  const [info, setInfo] = useState(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const describe = async () => {
    if (!refName) return;
    try {
      const result = await store.call('credential/describe', {
        ref: refName
      });
      setInfo(result);
    } catch (failure) {
      setInfo({
        available: false,
        configured: false,
        writable: false,
        error: failure
      });
    }
  };
  useEffect(() => {
    let live = true;
    if (!refName) {
      setInfo(null);
      return () => {
        live = false;
      };
    }
    store.call('credential/describe', {
      ref: refName
    }).then(result => {
      if (!live) return;
      setInfo(result);
    }, () => {
      if (live) setInfo({
        available: false,
        configured: false,
        writable: false
      });
    });
    return () => {
      live = false;
    };
  }, [store, refName]);
  if (!refName) return <div className={kit.hint}>{t('authRef')}</div>;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await store.call('credential/set', {
        ref: refName,
        value
      });
      setValue('');
      await describe();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };
  const clear = async () => {
    setBusy(true);
    setError(null);
    try {
      await store.call('credential/unset', {
        ref: refName
      });
      await describe();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };
  const configured = info?.configured === true;
  return <div className={css.inline}><span className={kit.hint} data-tone={configured ? 'ok' : undefined}>{configured ? `${t('configured')}${info?.masked ? ` ${info.masked}` : ''}` : t('notConfigured')}</span>{info?.available === false ? <span className={kit.hint}>{t('credentialUnavailable')}</span> : <><Input.Password size="small" className={css.input} autoComplete="off" value={value} placeholder={t('credentials')} onChange={next => setValue(typeof next === 'string' ? next : '')} disabled={busy} /><Button size="small" onClick={save} disabled={busy || value.trim() === ''}>{t('saveKey')}</Button>{configured ? <Button size="small" onClick={clear} disabled={busy}>{t('clearKey')}</Button> : null}</>}{error === null ? null : <span className={css.error}>{error.message ?? t('saveFailed')}</span>}</div>;
}
