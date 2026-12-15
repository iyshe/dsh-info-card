/** Shared dialog frame: quiet sections, an Arco form grid and a footer row. */
import * as React from 'react';
import { Form, Typography } from '../../ui/arco.tsx';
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
  return <section className={css.section}><div className={css.head}><Typography.Text bold className={css.title}>{title}</Typography.Text>{hint === undefined ? null : <Typography.Text type="secondary" className={css.hint}>{hint}</Typography.Text>}{actions === undefined ? null : <span className={css.headactions}>{actions}</span>}</div><div className={css.body}>{children}</div></section>;
}

/**
 * Label/control layout powered by the component set's Form. `columns={1}`
 * stacks every field (label above control); the default is one fixed label
 * column with the control beside it. Forms never bind the editors' drafts:
 * the values stay in each editor's own state.
 */
export function FieldGrid({
  children = null,
  columns = 2
}) {
  return <Form layout={columns === 1 ? 'vertical' : 'horizontal'} labelCol={{
      flex: '132px'
    }} wrapperCol={{
      flex: 1
    }} labelAlign="left" colon={false} className={css.grid}>{children}</Form>;
}

/** One form field: the Form.Item supplies the label column, help and hint. */
export function Field({
  label,
  hint = undefined,
  help = undefined,
  wide = false,
  children = null
}) {
  const tooltip = help === undefined ? undefined : {
    content: help,
    icon: <span className={css.help} tabIndex={0} role="img" aria-label={typeof help === 'string' ? help : undefined}>{INFO}</span>,
    trigger: ['hover', 'focus']
  };
  return <Form.Item layout={wide ? 'vertical' : undefined} label={label} tooltip={tooltip as any} extra={hint} className={css.field}>{children}</Form.Item>;
}

/** Dialog footer: secondary actions on the left, commit actions on the right. */
export function DialogFooter({
  children = null,
  actions = null
}) {
  return <div className={css.footer}><span className={css.footerleft}>{children}</span><span className={css.footerright}>{actions}</span></div>;
}
