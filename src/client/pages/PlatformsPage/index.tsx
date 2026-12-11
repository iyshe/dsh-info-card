/** Platforms page: the platform list, its status, and the platform editor dialog. */
import * as React from 'react';
import { useEffect, useState } from 'react';
import { platformStatusLabel } from '../../app/i18n.ts';
import { platformStatusTone } from '../../app/format.ts';
import { RowMenu, StateDot } from '../../components/PageParts/index.tsx';
import { PlatformModal } from '../../components/PlatformModal/index.tsx';
import { InterfaceModal } from '../../components/InterfaceModal/index.tsx';
import css from './index.module.css';
import chrome from '../../components/PageParts/index.module.css';
export function PlatformsPage({
  ctx,
  store,
  definitions,
  state,
  t,
  active,
  intent,
  onIntentHandled,
  onError
}) {
  const [modal, setModal] = useState(null);
  const [interfaceModal, setInterfaceModal] = useState(null);
  const platforms = definitions.platforms ?? [];
  const openCreate = () => setModal({
    platform: null
  });
  const openEdit = platform => setModal({
    platform
  });
  const closeModal = () => setModal(null);
  const handleSaved = saved => {
    const created = modal?.platform === null || modal?.platform === undefined;
    closeModal();
    if (created) setInterfaceModal({
      platform: saved
    });
  };
  useEffect(() => {
    if (intent?.tab === 'platforms' && intent.action === 'create') {
      openCreate();
      onIntentHandled();
    }
  }, [intent]);
  const labelOf = platform => {
    const label = platform.label;
    if (label !== null && typeof label === 'object') return label[active.startsWith('zh') ? 'zh' : 'en'] ?? platform.id;
    return label ?? platform.id;
  };
  const refs = id => (definitions.defs ?? []).filter(def => def.preset === id).length;
  const removePlatform = async id => {
    try {
      await store.call('platform/delete', {
        id
      });
      await store.loadDefinitions();
    } catch (failure) {
      onError(failure);
    }
  };
  if (platforms.length === 0) {
    return <section className={chrome.pane}><div className={chrome.empty}><p className={chrome.emptytext}>{t('noPlatforms')}</p><button type="button" className={chrome.action} data-variant="primary" onClick={openCreate}>{`+ ${t('newPlatform')}`}</button></div>{modal !== null ? <PlatformModal ctx={ctx} store={store} t={t} active={active} definitions={definitions} platform={null} readOnly={false} onClose={closeModal} onSaved={handleSaved} onError={onError} /> : null}{interfaceModal !== null ? <InterfaceModal store={store} t={t} active={active} platform={interfaceModal.platform} onClose={() => setInterfaceModal(null)} onError={onError} /> : null}</section>;
  }
  return <section className={chrome.pane}><ul className={css.rows}>{platforms.map(platform => {
    const tone = platformStatusTone(platform.status);
    const count = platform.interfaces?.length ?? 0;
    return <li key={platform.id} className={css.row}><div role="button" tabIndex={0} className={css.rowbtn} aria-label={`${labelOf(platform)} ${platform.builtin ? t('builtin') : t('modeEdit')}`} onClick={() => openEdit(platform)} onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openEdit(platform);
      }
    }}><StateDot tone={tone} /><span className={css.rowmain}><span className={css.rowtitle}>{labelOf(platform)}{platform.builtin ? <span className={css.badge}>{t('builtin')}</span> : null}</span><span className={css.rowmeta}>{`${count} ${t('interfaces')} · ${refs(platform.id)} ${t('summaryMetrics')}`}</span></span><span className={css.rowstate} data-tone={tone}>{platformStatusLabel(t, platform.status)}</span></div>{platform.builtin ? null : <div className={css.rowactions}><RowMenu label={t('rowActions')} t={t} items={[{
          key: 'interfaces',
          label: t('sectionInterfaces'),
          onSelect: () => setInterfaceModal({
            platform
          })
        }, {
          key: 'edit',
          label: t('modeEdit'),
          onSelect: () => openEdit(platform)
        }, {
          key: 'remove',
          label: t('remove'),
          confirm: {
            title: t('deletePlatformTitle'),
            content: `${t('deletePlatformConfirm')} ${t('affectedCards')}: ${refs(platform.id)}`,
            onOk: () => removePlatform(platform.id)
          }
        }]} /></div>}</li>;
  })}</ul><button type="button" className={css.addrow} onClick={openCreate}>{`+ ${t('newPlatform')}`}</button><p className={chrome.note}>{t('builtinPlatformHint')}</p>{modal !== null ? <PlatformModal ctx={ctx} store={store} t={t} active={active} definitions={definitions} platform={modal.platform} readOnly={modal.platform?.builtin === true} onClose={closeModal} onSaved={handleSaved} onError={onError} /> : null}{interfaceModal !== null ? <InterfaceModal store={store} t={t} active={active} platform={interfaceModal.platform} onClose={() => setInterfaceModal(null)} onError={onError} /> : null}</section>;
}