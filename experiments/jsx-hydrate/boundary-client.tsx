// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import { use } from 'hono/jsx'
import { render } from 'hono/jsx/dom'
import { apps } from './boundary-app'
import { hydrate } from './hydrate'

const root = document.getElementById('root')
window.mismatches = []
window.start = async (name, ready) => {
  let resolve
  const data = new Promise((r) => (resolve = r))
  window.resolveData = () => resolve('data')
  if (ready) {
    resolve('data')
    try {
      use(data)
    } catch {
      await data // `use()` returns the value from now on
    }
  }
  root.querySelectorAll('*').forEach((el) => (el.fromServer = true))
  window.texts = []
  new MutationObserver(() => window.texts.push(root.textContent)).observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
  })
  window.data = data
  hydrate(apps[name](data), root, {
    onMismatch: (_, expected, actual) =>
      window.mismatches.push(`${expected} <- ${actual?.nodeName ?? 'nothing'}`),
  })
}
// The HTML has to be the same as the one of a normal render
window.compare = (name, data) => {
  const el = document.createElement('div')
  render(apps[name](data), el)
  return [root.innerHTML, el.innerHTML]
}
// "*" is an element of the server that is still used
window.view = () => {
  const show = (n) =>
    n.nodeType === 3
      ? n.data
      : n.nodeType === 8
        ? `<!--${n.data}-->`
        : `<${n.localName}${n.fromServer ? '*' : ''}>${[...n.childNodes].map(show).join('')}${n.localName === 'input' ? `[${n.value}]` : ''}</>`
  return [...root.childNodes].map(show).join('')
}
