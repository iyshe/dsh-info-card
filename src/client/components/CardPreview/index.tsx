/** Read-only card rendering shared by the editor preview and the cards grid: the same cells the live card uses. */
import * as React from 'react';
import { PLACEMENT_TOKENS, presetFor, resolveCardBox } from '../../app/placement-presets.ts';
import { cardRows, cellLabelText } from '../../app/cards.ts';
import { CellRow } from '../Metric/index.tsx';
import { CardTitle } from '../CardTitle/index.tsx';
import { cardCustomStyle } from '../style.ts';
import { labelRailStyle, useLabelRail } from '../LabelRail/index.tsx';
import kit from '../CardKit/kit.module.css';

function placeholder(id) {
  return {
    id,
    label: id,
    status: 'loading',
    display: { type: 'text' },
  };
}

export function CardPreview({
  card,
  metrics,
  emptyHint,
  preset,
  referenceWidth = PLACEMENT_TOKENS.previewWidth,
  t = key => key,
  now = Date.now()
}) {
  const rows = cardRows(card);
  const byId = new Map<string, any>((metrics ?? []).filter(Boolean).map(metric => [metric.id, metric]));
  const rail = useLabelRail(rows.flatMap(row => row.cells.map(cell => cellLabelText(cell, byId.get(cell.metric) ?? placeholder(cell.metric)))));
  const resolved = resolveCardBox(card, preset ?? presetFor(undefined), {
    referenceWidth,
    single: true
  });
  const total = rows.reduce((count, row) => count + row.cells.length, 0);
  return <div className={kit.card} data-bare={card.bare === true ? 'true' : undefined} data-compact={card.compact === true ? 'true' : undefined} data-explicit-width={resolved.explicitWidth ? 'true' : undefined} data-explicit-height={resolved.explicitHeight ? 'true' : undefined} data-label-rail={rail === undefined ? undefined : 'true'} style={{
    pointerEvents: 'none',
    cursor: 'default',
    ...(resolved.width === undefined ? {} : {
      width: resolved.width
    }),
    ...(resolved.height === undefined ? {} : {
      height: resolved.height
    }),
    ...cardCustomStyle(card),
    ...labelRailStyle(rail)
  }}><CardTitle card={card} /><div className={kit.body}>{total === 0 ? <span className={kit.hint}>{emptyHint}</span> : <span className={kit.rows}>{rows.map((row, rowIndex) => {
      const rowMetrics = row.cells.map(cell => byId.get(cell.metric) ?? placeholder(cell.metric));
      return <CellRow key={rowIndex} rowIndex={rowIndex} cells={row.cells} metrics={rowMetrics} card={card} t={t} now={now} />;
    })}</span>}</div></div>;
}
