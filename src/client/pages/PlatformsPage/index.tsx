/** Platforms page: the platform list, its status, and the platform editor dialog. */
import * as React from 'react';
import { useEffect, useState } from 'react';
import { platformStatusLabel } from '../../app/i18n.ts';
import { platformStatusTone } from '../../app/format.ts';
import { Button, Empty, List, Tag } from '../../ui/arco.tsx';
import { RowMenu, StateDot } from '../../components/PageParts/index.tsx';
import { PlatformModal } from '../../components/PlatformModal/index.tsx';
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
  const platforms = definitions.platforms ?? [];
  const openCreate = () => setModal({
    platform: null
  });
  const openEdit = platform => setModal({
    platform
  });
  const closeModal = () => setModal(null);
  const handleSaved = () => closeModal();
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
  const refs = id => (definitions.defs ?? []).filter(def => def.platform === id).length;
  const crossRefs = id => {
    const refs = definitions?.dependencies?.platforms?.[id];
    const ownParamOwners = new Set((definitions.platforms ?? []).find(platform => platform.id === id)?.params?.map(param => `${id}:${param.key}`) ?? []);
    const params = (refs?.params ?? []).filter(owner => !ownParamOwners.has(owner)).length;
    const items = (refs?.defs ?? []).filter(defId => (definitions.defs ?? []).find(def => def.id === defId)?.platform !== id).length;
    return { params, items };
  };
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
    return <section className={chrome.pane}><div className={chrome.empty}><Empty description={t('noPlatforms')} /><Button size="small" type="primary" onClick={openCreate}>{`+ ${t('newPlatform')}`}</Button></div>{modal !== null ? <PlatformModal ctx={ctx} store={store} t={t} active={active} definitions={definitions} platform={null} readOnly={false} onClose={closeModal} onSaved={handleSaved} onError={onError} /> : null}</section>;
  }
  return <section className={chrome.pane}><List className={css.rows} split={false} bordered={false}>{platforms.map(platform => {
    const tone = platformStatusTone(platform.status);
    const preset = platform.builtin !== true && typeof platform.preset === 'string' && platform.preset !== '';
    const tagLabel = platform.builtin ? t('builtin') : preset ? t('presetPlatform') : null;
    return <List.Item key={platform.id} className={css.row} data-row=""><div role="button" tabIndex={0} className={css.rowbtn} aria-label={`${labelOf(platform)} ${tagLabel ?? t('modeEdit')}`} onClick={() => openEdit(platform)} onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openEdit(platform);
      }
    }}><StateDot tone={tone} /><span className={css.rowmain}><span className={css.rowtitle}>{labelOf(platform)}{platform.builtin ? <Tag size="small" className={css.badge}>{t('builtin')}</Tag> : preset ? <Tag size="small" className={css.badge}>{t('presetPlatform')}</Tag> : null}</span><span className={css.rowmeta}>{`${refs(platform.id)} ${t('summaryMetrics')} · ${(platform.params ?? []).length} ${t('platformParams')}`}</span></span><span className={css.rowstate} data-tone={tone}>{platformStatusLabel(t, platform.status)}</span></div>{platform.builtin ? null : <div className={css.rowactions}><RowMenu label={t('rowActions')} t={t} items={[{
      key: 'edit',
      label: t('modeEdit'),
      onSelect: () => openEdit(platform)
    }, {
      key: 'remove',
      label: t('remove'),
      confirm: {
        title: t('deletePlatformTitle'),
        content: `${t('deletePlatformConfirm')} ${t('affectedCards')}: ${refs(platform.id)} · ${t('platformParams')}: ${crossRefs(platform.id).params} · ${t('summaryMetrics')}: ${crossRefs(platform.id).items}`,
        onOk: () => removePlatform(platform.id)
      }
    }]} /></div>}</List.Item>;
  })}</List><Button type="dashed" size="small" long onClick={openCreate}>{`+ ${t('newPlatform')}`}</Button><p className={chrome.note}>{t('builtinPlatformHint')}</p>{modal !== null ? <PlatformModal ctx={ctx} store={store} t={t} active={active} definitions={definitions} platform={modal.platform} readOnly={modal.platform?.builtin === true} onClose={closeModal} onSaved={handleSaved} onError={onError} /> : null}</section>;
}
