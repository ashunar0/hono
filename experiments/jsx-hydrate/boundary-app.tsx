// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import { ErrorBoundary, Suspense, use } from 'hono/jsx'
import { createPortal } from 'hono/jsx/dom'
import { signal } from 'hono/jsx/signal'
import { apps as base } from './app'

declare const SERVER: boolean

const Counter = () => {
  const n = signal(0)
  return <button onClick={() => n.value++}>{n}</button>
}
const Throw = ({ when }) => {
  if (when) {
    throw new Error('expected')
  }
  return <b>content</b>
}
const Later = () => {
  const bad = signal(false)
  if (bad.value) {
    throw new Error('expected')
  }
  return <b onClick={() => (bad.value = true)}>content</b>
}
const Data = ({ data }) => (
  <p>
    <b>{use(data)}</b>
    <input />
  </p>
)
const Boundary = ({ children }) => (
  <section>
    <i>before</i>
    <ErrorBoundary fallback={<em>failed</em>}>{children}</ErrorBoundary>
    <Counter />
  </section>
)
const Loading = ({ data }) => (
  <Suspense fallback={<em>loading</em>}>
    <Data data={data} />
  </Suspense>
)
export const apps = {
  ...base,
  ok: () => (
    <Boundary>
      <Throw />
    </Boundary>
  ),
  bothFail: () => (
    <Boundary>
      <Throw when />
    </Boundary>
  ),
  serverFails: () => (
    <Boundary>
      <Throw when={SERVER} />
    </Boundary>
  ),
  clientFails: () => (
    <Boundary>
      <Throw when={!SERVER} />
    </Boundary>
  ),
  later: () => (
    <Boundary>
      <Later />
    </Boundary>
  ),
  suspense: (data) => (
    <section>
      <i>before</i>
      <Loading data={data} />
      <Counter />
    </section>
  ),
  nested: (data) => (
    <Boundary>
      <Loading data={data} />
    </Boundary>
  ),
  portal: () => (
    <section>
      <i>before</i>
      {!SERVER && createPortal(<b>portal</b>, document.body)}
      <Counter />
    </section>
  ),
}
