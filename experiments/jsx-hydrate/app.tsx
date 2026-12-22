// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import { effect, signal } from 'SIG'

declare const SERVER: boolean
export const log = []
export const s = {
  count: signal(0),
  name: signal(''),
  checked: signal(false),
  pick: signal('a'),
  items: signal([1, 2, 3]),
  show: signal(false),
  empty: signal(''),
}

const Counter = () => {
  const n = signal(0)
  return <button onClick={() => n.value++}>{n}</button>
}
const Form = () => (
  <form>
    <input id='free' name='free' />
    <input id='name' value={s.name} onInput={(e) => (s.name.value = e.target.value)} />
    <input
      id='check'
      type='checkbox'
      checked={s.checked}
      onChange={(e) => (s.checked.value = e.target.checked)}
    />
    <select id='pick' value={s.pick.value} onChange={(e) => (s.pick.value = e.target.value)}>
      <option value='a'>A</option>
      <option value='b'>B</option>
    </select>
    <output>
      {s.name}|{s.pick}
    </output>
  </form>
)
const List = () => (
  <>
    {s.items.value.map((i) => (
      <li key={i}>{i}</li>
    ))}
  </>
)
const Effect = () => {
  const el = { current: null }
  effect(() => {
    log.push('effect ' + s.count.value)
  })
  return (
    <p
      ref={(e) => {
        el.current = e
        if (e) log.push(e)
      }}
    >
      {s.count}
    </p>
  )
}
const Show = () => (
  <div>
    <p>a</p>
    {s.show.value && <h3>new</h3>}
    <p>b</p>
  </div>
)
export const apps = {
  counter: () => <Counter />,
  form: () => <Form />,
  list: () => (
    <ul>
      <List />
      <li>end</li>
    </ul>
  ),
  text: () => (
    <p>
      Count: {s.count}! {s.empty}
      <b>b</b>
    </p>
  ),
  effect: () => <Effect />,
  textDiff: () => (
    <div>
      <i>same</i>
      <p>{SERVER ? 'server' : 'client'}</p>
      <u>after</u>
    </div>
  ),
  tagDiff: () => (
    <div>
      <i>same</i>
      {SERVER ? <p>x</p> : <h2>x</h2>}
      <u>after</u>
    </div>
  ),
  extra: () => (
    <div>
      <i>same</i>
      {SERVER && <p>extra</p>}
    </div>
  ),
  fewer: () => (
    <div>
      <i>same</i>
      {!SERVER && <p>more</p>}
    </div>
  ),
  attrDiff: () => (
    <p class={SERVER ? 'server' : 'client'} {...(SERVER ? { title: 'only server' } : {})}>
      x
    </p>
  ),
  svg: () => (
    <svg viewBox='0 0 1 1'>
      <linearGradient id='g' />
      <circle r='1' />
    </svg>
  ),
  html: () => <div dangerouslySetInnerHTML={{ __html: '<em>raw</em>' }} />,
  title: () => (
    <div>
      <title>T</title>
      <p>x</p>
    </div>
  ),
  show: () => <Show />,
  table: () => (
    <table>
      <tr>
        <td>x</td>
      </tr>
    </table>
  ),
}
