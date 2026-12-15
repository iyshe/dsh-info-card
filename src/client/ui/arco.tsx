/**
 * Single entry point for the page-level component set.
 *
 * Pages import from here and never from Arco directly: the barrel keeps the
 * style imports, the popup host and the theme bridge in one place, and gives
 * the render smoke tests one module to stand in for. Only components the pages
 * actually render are listed; the rest would only grow the client artifact.
 */
// Arco's imperative APIs (Modal.confirm, Message, Notification) render through a
// helper that only knows ReactDOM.createRoot when this side-effect module injects
// it. The host provides React 19, whose react-dom entry no longer exports
// createRoot, so without this import the fallback ReactDOM.render throws.
import '@arco-design/web-react/es/_util/react-19-adapter'
import * as React from 'react'
import ConfigProvider from '@arco-design/web-react/es/ConfigProvider'
import Modal from '@arco-design/web-react/es/Modal'
import Button from '@arco-design/web-react/es/Button'
import Input from '@arco-design/web-react/es/Input'
import InputNumber from '@arco-design/web-react/es/InputNumber'
import Select from '@arco-design/web-react/es/Select'
import AutoComplete from '@arco-design/web-react/es/AutoComplete'
import ColorPicker from '@arco-design/web-react/es/ColorPicker'
import Checkbox from '@arco-design/web-react/es/Checkbox'
import Switch from '@arco-design/web-react/es/Switch'
import Popconfirm from '@arco-design/web-react/es/Popconfirm'
import Alert from '@arco-design/web-react/es/Alert'
import Space from '@arco-design/web-react/es/Space'
import Tooltip from '@arco-design/web-react/es/Tooltip'
import Progress from '@arco-design/web-react/es/Progress'
import Tabs from '@arco-design/web-react/es/Tabs'
import List from '@arco-design/web-react/es/List'
import Dropdown from '@arco-design/web-react/es/Dropdown'
import Menu from '@arco-design/web-react/es/Menu'
import Typography from '@arco-design/web-react/es/Typography'
import Form from '@arco-design/web-react/es/Form'
import Empty from '@arco-design/web-react/es/Empty'
import Skeleton from '@arco-design/web-react/es/Skeleton'
import Tag from '@arco-design/web-react/es/Tag'
import { arcoPortalHost } from '../app/arco-theme.ts'

import '@arco-design/web-react/es/ConfigProvider/style/css.js'
import '@arco-design/web-react/es/Modal/style/css.js'
import '@arco-design/web-react/es/Button/style/css.js'
import '@arco-design/web-react/es/Input/style/css.js'
import '@arco-design/web-react/es/InputNumber/style/css.js'
import '@arco-design/web-react/es/Select/style/css.js'
import '@arco-design/web-react/es/AutoComplete/style/css.js'
import '@arco-design/web-react/es/ColorPicker/style/css.js'
import '@arco-design/web-react/es/Checkbox/style/css.js'
import '@arco-design/web-react/es/Switch/style/css.js'
import '@arco-design/web-react/es/Popconfirm/style/css.js'
import '@arco-design/web-react/es/Alert/style/css.js'
import '@arco-design/web-react/es/Space/style/css.js'
import '@arco-design/web-react/es/Tooltip/style/css.js'
import '@arco-design/web-react/es/Progress/style/css.js'
import '@arco-design/web-react/es/Tabs/style/css.js'
import '@arco-design/web-react/es/List/style/css.js'
import '@arco-design/web-react/es/Dropdown/style/css.js'
import '@arco-design/web-react/es/Menu/style/css.js'
import '@arco-design/web-react/es/Typography/style/css.js'
import '@arco-design/web-react/es/Form/style/css.js'
import '@arco-design/web-react/es/Empty/style/css.js'
import '@arco-design/web-react/es/Skeleton/style/css.js'
import '@arco-design/web-react/es/Tag/style/css.js'

export {
  ConfigProvider,
  Modal,
  Button,
  Input,
  InputNumber,
  Select,
  AutoComplete,
  ColorPicker,
  Checkbox,
  Switch,
  Popconfirm,
  Alert,
  Space,
  Tooltip,
  Progress,
  Tabs,
  List,
  Dropdown,
  Menu,
  Typography,
  Form,
  Empty,
  Skeleton,
  Tag,
}

/** Keeps every popup inside the plugin-owned scope so host styles stay untouched. */
export function ArcoProvider({ children }: any) {
  return <ConfigProvider getPopupContainer={() => arcoPortalHost()}>{children}</ConfigProvider>
}

/** Props every dialog needs to stay inside the scoped popup host. */
export function popupProps() {
  return { getPopupContainer: () => arcoPortalHost() }
}
