/** Error boundary for plugin surfaces. */
import * as React from 'react'
import css from './Boundary.module.css'

export class Boundary extends React.Component<any, any> {
  constructor(props: any) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error: any) {
    return { error }
  }

  render() {
    if (this.state.error !== null) {
      return <div className={css.boundary} role="alert">{`info-card: ${this.state.error?.message ?? 'render failed'}`}</div>
    }
    return this.props.children
  }
}