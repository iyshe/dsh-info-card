/** Card header title: visible only when the card label has text. */
import * as React from 'react'
import { cardTitle } from '../../app/cards.ts'
import kit from '../CardKit/kit.module.css'

export function CardTitle({ card }: any) {
  const title = cardTitle(card)
  if (title === null) return null
  return <span className={kit.title} data-card-title="" title={title}>{title}</span>
}
