// Hydration as an outside package. It uses only the public `render()` of `hono/jsx/dom`.
import { render } from '../../src/jsx/dom'

// `expected` is undefined when the server has an extra node
type Options = {
  onMismatch?: (parent: Node, expected: string | undefined, actual: Node | null) => void
}

// The server leaves these where the component is, but the client moves them to <head>
const hoisted = /^(?:title|meta|link|style|script)$/
export const hydrate = (jsx: any, container: HTMLElement, { onMismatch }: Options = {}): void => {
  // the next node to reuse in each reused parent
  const cursors = new Map<Node, ChildNode | null>([[container, container.firstChild]])
  const restores: (() => void)[] = []

  const dropRest = (parent: Node) => {
    let node = cursors.get(parent)
    while (node) {
      const next: ChildNode | null = node.nextSibling
      // Hono may have already replaced it, like the text of <textarea>
      if (node.parentNode === parent && !isExtra(node, undefined)) {
        onMismatch?.(parent, undefined, node)
      }
      node.remove()
      node = next
    }
    cursors.set(parent, null)
  }

  // `node` is not a ChildNode here, because the types of Cloudflare Workers change Text and Element
  const insert = (parent: Node, node: Node, before: ChildNode | null): ChildNode =>
    parent.insertBefore(node, before) as ChildNode

  // What Hono adds to the HTML, or moves to <head>
  const isExtra = (node: Node, tag: string | undefined) =>
    node.nodeType === 8 ||
    (node.nodeType === 1 &&
      (node as Element).localName !== tag &&
      (hoisted.test((node as Element).localName) ||
        // the markers of Suspense and ErrorBoundary in a stream
        (node as Element).matches('template[id^="H:"],template[id^="E:"],template[data-hono-target]')))

  // Find the node for the next child of `parent`. At a mismatch, only the node that is different is
  // replaced: skip to a later sibling with the same tag, or put a new node here.
  const find = (
    parent: Node,
    tag: string | undefined,
    text: string,
    ns?: string
  ): ChildNode | undefined => {
    if (!cursors.has(parent)) {
      return // inside a new element or a portal
    }
    let node = cursors.get(parent) as ChildNode | null
    while (node && isExtra(node, tag)) {
      const skipped: ChildNode = node
      node = node.nextSibling
      skipped.remove()
    }
    cursors.set(parent, node)
    if (tag === undefined) {
      if (text && node?.nodeType === 3 && (node as Text).data.startsWith(text)) {
        if ((node as Text).data.length > text.length) {
          ;(node as Text).splitText(text.length) // the parser joined the texts next to each other
        }
        cursors.set(parent, node.nextSibling)
        return node
      }
      if (text) {
        onMismatch?.(parent, JSON.stringify(text), node)
      }
      // the parser makes no node for an empty text
      return insert(parent, document.createTextNode(text), node)
    }
    let found = node
    while (found && (found as Element).localName !== tag) {
      found = found.nextSibling
    }
    if (found !== node || !node) {
      onMismatch?.(parent, tag, node)
    }
    if (!found) {
      return insert(
        parent,
        ns ? document.createElementNS(ns, tag) : document.createElement(tag),
        node
      )
    }
    while (node && node !== found) {
      const skipped: ChildNode = node
      node = node.nextSibling
      skipped.remove()
    }
    cursors.set(parent, found.nextSibling)
    cursors.set(found, found.firstChild)
    keepInput(found as HTMLInputElement)
    return found
  }

  // `onChange` listens to `input` in Hono, so dispatch both
  const notify = (el: Element) =>
    ['input', 'change'].forEach((type) => el.dispatchEvent(new Event(type, { bubbles: true })))

  // What the user typed before the hydration wins, and the component is told with an event
  const keepInput = (el: HTMLInputElement) => {
    const name = el.localName
    if (name === 'select') {
      const select = el as unknown as HTMLSelectElement
      const index = select.selectedIndex
      const initial = Math.max(
        0,
        [...select.options].findIndex((o) => o.defaultSelected)
      )
      if (index !== initial) {
        restores.push(() => {
          select.selectedIndex = index
          notify(el)
        })
      }
    } else if (name === 'input' && /^(?:checkbox|radio)$/.test(el.type)) {
      const checked = el.checked
      if (checked !== el.defaultChecked) {
        restores.push(() => {
          el.checked = checked
          notify(el)
        })
      }
    } else if ((name === 'input' || name === 'textarea') && el.value !== el.defaultValue) {
      const { value, selectionStart, selectionEnd } = el
      restores.push(() => {
        if (el.value !== value) {
          el.value = value
          if (selectionStart !== null) {
            el.setSelectionRange(selectionStart, selectionEnd)
          }
        }
        notify(el)
      })
    }
  }

  const adoptText = (parent: Node, text: string): any => find(parent, undefined, text)
  const adoptElement = (parent: Node, tag: string, props: any, ns?: string): any => {
    const node = find(parent, tag, '', ns)
    if (!node) {
      return
    }
    const applied: Record<string, unknown> = {}
    const html = props.dangerouslySetInnerHTML
    if (html && cursors.has(node) && (node as Element).innerHTML === html.__html) {
      applied.dangerouslySetInnerHTML = html
      cursors.delete(node)
    }
    // Hono writes the initial value even if it is the same, and it breaks what the user is typing (and the IME).
    // For a signal, give its current value: Hono still subscribes to it, but skips the first write.
    if (cursors.has(node) && (tag === 'input' || tag === 'textarea') && 'value' in props) {
      const initial = typeof props.value?.peek === 'function' ? props.value.peek() : props.value
      if (String(initial ?? '') === (node as HTMLInputElement).defaultValue) {
        applied.value = initial
      }
    }
    return { element: node, applied }
  }
  render(jsx, container, { adoptText, adoptElement })
  cursors.forEach((_, parent) => dropRest(parent))
  restores.forEach((restore) => restore())
}
