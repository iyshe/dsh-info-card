/**
 * Single entry point for the page-level component set.
 *
 * Pages import from here and never from Arco directly: the barrel keeps the
 * style imports, the popup host and the theme bridge in one place, and gives
 * the render smoke tests one module to stand in for. Only components the pages
 * actually render are listed; the rest would only grow the client artifact.
 */
import * as React from 'react'
import ConfigProvider from '@arco-design/web-react/es/ConfigProvider'
import Modal from '@arco-design/web-react/es/Modal'
import Button from '@arco-design/web-react/es/Button'
import Input from '@arco-design/web-react/es/Input'
import InputNumber from '@arco-design/web-react/es/InputNumber'
import Select from '@arco-design/web-react/es/Select'
import ColorPicker from '@arco-design/web-react/es/ColorPicker'
import Checkbox from '@arco-design/web-react/es/Checkbox'
import Switch from '@arco-design/web-react/es/Switch'
import Tabs from '@arco-design/web-react/es/Tabs'
import Empty from '@arco-design/web-react/es/Empty'
import Popconfirm from '@arco-design/web-react/es/Popconfirm'
import Alert from '@arco-design/web-react/es/Alert'
import Space from '@arco-design/web-react/es/Space'
import { arcoPortalHost } from '../app/arco-theme.ts'

import '@arco-design/web-react/es/ConfigProvider/style/css.js'
import '@arco-design/web-react/es/Modal/style/css.js'
import '@arco-design/web-react/es/Button/style/css.js'
import '@arco-design/web-react/es/Input/style/css.js'
import '@arco-design/web-react/es/InputNumber/style/css.js'
import '@arco-design/web-react/es/Select/style/css.js'
import '@arco-design/web-react/es/ColorPicker/style/css.js'
import '@arco-design/web-react/es/Checkbox/style/css.js'
import '@arco-design/web-react/es/Switch/style/css.js'
import '@arco-design/web-react/es/Tabs/style/css.js'
import '@arco-design/web-react/es/Empty/style/css.js'
import '@arco-design/web-react/es/Popconfirm/style/css.js'
import '@arco-design/web-react/es/Alert/style/css.js'
import '@arco-design/web-react/es/Space/style/css.js'

export {
  ConfigProvider,
  Modal,
  Button,
  Input,
  InputNumber,
  Select,
  ColorPicker,
  Checkbox,
  Switch,
  Tabs,
  Empty,
  Popconfirm,
  Alert,
  Space,
}

/** Keeps every popup inside the plugin-owned scope so host styles stay untouched. */
export function ArcoProvider({ children }: any) {
  return <ConfigProvider getPopupContainer={() => arcoPortalHost()}>{children}</ConfigProvider>
}

/** Props every dialog needs to stay inside the scoped popup host. */
export function popupProps() {
  return { getPopupContainer: () => arcoPortalHost() }
}