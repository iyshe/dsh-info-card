/** Shared dialog frame: quiet sections, a label/control grid and a footer row. */
import * as React from 'react';
import { Tooltip, popupProps } from '../../ui/arco.tsx';
import css from './index.module.css';

/** Class the three editors put on the Arco modal root so the host keeps header/footer fixed. */
export const DIALOG_CLASS = 'dsh-ip-dialog';

const INFO = <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.2" /><path d="M6 5.4v2.8" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /><circle cx="6" cy="3.8" r=".65" fill="currentColor" /></svg>;

/** One titled block inside a dialog; sections are separated by a hairline. */
export function DialogSection({
  title,
  hint = undefined,
  actions = undefined,
  children = null
}) {
  return <section className={css.section}><div className={css.head}><h3 className={css.title}>{title}</h3>{hint === undefined ? null : <p className={css.hint}>{hint}</p>}{actions === undefined ? null : <span className={css.headactions}>{actions}</span>}</div><div className={css.body}>{children}</div></section>;
}

/** Label/control grid; `wide` fields span both columns. */
export function FieldGrid({
  children = null,
  columns = 2
}) {
  return <div className={css.grid} data-columns={columns}>{children}</div>;
}

export function Field({
  label,
  hint = undefined,
  help = undefined,
  wide = false,
  children = null
}) {
  return <div className={css.field} data-wide={wide ? 'true' : undefined}><span className={css.labelwrap}><span className={css.label}>{label}</span>{help === undefined ? null : <Tooltip content={help} position="top" {...popupProps()}><span className={css.help} tabIndex={0} role="img" aria-label={help}>{INFO}</span></Tooltip>}</span><div className={css.control}>{children}{hint === undefined ? null : <span className={css.fieldhint}>{hint}</span>}</div></div>;
}

/** Dialog footer: secondary actions on the left, commit actions on the right. */
export function DialogFooter({
  children = null,
  actions = null
}) {
  return <div className={css.footer}><span className={css.footerleft}>{children}</span><span className={css.footerright}>{actions}</span></div>;
}