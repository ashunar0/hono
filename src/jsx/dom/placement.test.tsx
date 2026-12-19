/** @jsxImportSource ../ */
import { JSDOM } from 'jsdom'
import { render } from '.'
import { batch, signal } from '../signal'

describe('placement of the children', () => {
  let root: HTMLElement
  beforeEach(() => {
    const dom = new JSDOM('<div id="root"></div>')
    global.document = dom.window.document
    global.HTMLElement = dom.window.HTMLElement
    global.SVGElement = dom.window.SVGElement
    global.Text = dom.window.Text
    root = document.getElementById('root') as HTMLElement
  })

  const setup = (initial: string[]) => {
    const items = signal(initial)
    const List = () => (
      <>
        {items.value.map((n) => (
          <button key={n}>{n}</button>
        ))}
      </>
    )
    render(
      <p>
        <i>[</i>
        <List />
        <i>]</i>
      </p>,
      root
    )
    const p = root.querySelector('p') as HTMLElement
    let moved = 0
    const insertBefore = p.insertBefore
    p.insertBefore = function <T extends Node>(node: T, ref: Node | null): T {
      moved += node.parentNode ? 1 : 0
      return insertBefore.call(this, node, ref) as T
    }
    return (next: string[]) => {
      moved = 0
      batch(() => {
        items.value = next
      })
      expect(p.textContent).toBe(`[${next.join('')}]`)
      return moved
    }
  }

  it.each([
    ['append', 'abc', 'abcd', 0],
    ['prepend', 'abc', 'xabc', 0],
    ['insert', 'abc', 'axbc', 0],
    ['remove', 'abcd', 'acd', 0],
    ['replace all', 'abc', 'xyz', 0],
    ['clear', 'abc', '', 0],
    ['fill', '', 'abc', 0],
    ['first to last', 'abcd', 'bcda', 1],
    ['swap the neighbors', 'abcd', 'acbd', 1],
  ])('should not move more than needed: %s', (_, from, to, expected) => {
    expect(setup([...from])([...to])).toBe(expected)
  })

  it('should keep the focus when an item is added before a sibling', () => {
    const update = setup(['a', 'b'])
    root.querySelector('button')!.focus()
    update(['a', 'b', 'c'])
    expect(document.activeElement?.textContent).toBe('a')
  })

  it('should keep the order in random updates', () => {
    let seed = 1
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const update = setup([])
    for (let i = 0; i < 2000; i++) {
      update(
        [...'abcdefgh']
          .filter(() => random() < 0.6)
          .map((n) => [random(), n] as const)
          .sort(([a], [b]) => a - b)
          .map(([, n]) => n)
      )
    }
  })
})
