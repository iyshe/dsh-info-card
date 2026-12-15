/**
 * Stand-in for `@arco-design/web-react` in render smoke tests.
 *
 * The smoke tests execute page function bodies directly with the React stub, so
 * element types are never rendered. Every Arco component therefore collapses to
 * one element factory; statics used in JSX (`Form.Item`, `Tabs.TabPane`,
 * `Typography.Text`) hang off the same factory.
 */
const Component = props => ({ type: Component, props: props ?? {}, children: [] })

Component.Item = Component
Component.TabPane = Component
Component.Text = Component
Component.Title = Component
Component.Paragraph = Component
Component.Group = Component
Component.Option = Component
Component.OptGroup = Component
Component.TextArea = Component
Component.confirm = () => ({ close() {}, update() {} })
Component.info = Component.confirm
Component.success = Component.confirm
Component.error = Component.confirm
Component.warning = Component.confirm

export const ConfigProvider = Component
export const Modal = Component
export const Button = Component
export const Form = Component
export const Input = Component
export const InputNumber = Component
export const Select = Component
export const AutoComplete = Component
export const ColorPicker = Component
export const Checkbox = Component
export const Switch = Component
export const Tabs = Component
export const Card = Component
export const Tag = Component
export const Empty = Component
export const Popconfirm = Component
export const Alert = Component
export const Space = Component
export const Tooltip = Component
export const Typography = Component
export const Progress = Component

export default Component
