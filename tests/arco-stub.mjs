/**
 * Stand-in for `@arco-design/web-react` in render smoke tests.
 *
 * The smoke tests execute page function bodies directly with the React stub, so
 * element types are never rendered. Every Arco component becomes its own
 * element factory (so tests can tell components apart) and carries the statics
 * its JSX uses (`Form.Item`, `Tabs.TabPane`, `Typography.Text`, ...), each of
 * which points back at the same factory.
 */
function makeComponent(name) {
  const Component = props => ({ type: Component, props: props ?? {}, children: [] })
  Component.displayName = name
  Component.Item = Component
  Component.TabPane = Component
  Component.Pane = Component
  Component.Text = Component
  Component.Title = Component
  Component.Paragraph = Component
  Component.Group = Component
  Component.Option = Component
  Component.OptGroup = Component
  Component.TextArea = Component
  Component.Password = Component
  Component.Row = Component
  Component.Col = Component
  Component.Button = Component
  Component.Divider = Component
  Component.SubMenu = Component
  Component.confirm = () => ({ close() {}, update() {} })
  Component.info = Component.confirm
  Component.success = Component.confirm
  Component.error = Component.confirm
  Component.warning = Component.confirm
  return Component
}

export const ConfigProvider = makeComponent('ConfigProvider')
export const Modal = makeComponent('Modal')
export const Button = makeComponent('Button')
export const Form = makeComponent('Form')
export const Input = makeComponent('Input')
export const InputNumber = makeComponent('InputNumber')
export const Select = makeComponent('Select')
export const AutoComplete = makeComponent('AutoComplete')
export const ColorPicker = makeComponent('ColorPicker')
export const Checkbox = makeComponent('Checkbox')
export const Switch = makeComponent('Switch')
export const Tabs = makeComponent('Tabs')
export const Card = makeComponent('Card')
export const Tag = makeComponent('Tag')
export const Empty = makeComponent('Empty')
export const Popconfirm = makeComponent('Popconfirm')
export const Alert = makeComponent('Alert')
export const Space = makeComponent('Space')
export const Tooltip = makeComponent('Tooltip')
export const Typography = makeComponent('Typography')
export const Progress = makeComponent('Progress')
export const List = makeComponent('List')
export const Dropdown = makeComponent('Dropdown')
export const Menu = makeComponent('Menu')
export const Grid = makeComponent('Grid')
export const Divider = makeComponent('Divider')
export const Skeleton = makeComponent('Skeleton')

export default makeComponent('Arco')
