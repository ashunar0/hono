/** @jsxImportSource ../ */
import { JSDOM } from 'jsdom'
import { render, useState } from '.'
import { signal } from '../signal'
import type { RenderOptions } from './render'

describe('render() with adoptText and adoptElement', () => {
  beforeAll(() => {
    global.requestAnimationFrame = (cb) => setTimeout(cb)
  })

  let dom: JSDOM
  let root: HTMLElement
  const setup = (html: string) => {
    dom = new JSDOM(`<html><body><div id="root">${html}</div></body></html>`)
    global.document = dom.window.document
    global.HTMLElement = dom.window.HTMLElement
    global.SVGElement = dom.window.SVGElement
    global.Text = dom.window.Text
    root = document.getElementById('root') as HTMLElement
  }
  const query = <T extends Element = HTMLElement>(selector: string) =>
    root.querySelector(selector) as unknown as T

  // Give the nodes by the tag and the text
  const adopt = (
    elements: Record<string, Element | undefined>,
    applied?: Record<string, unknown>,
    texts: Record<string, Text | undefined> = {}
  ) => ({
    adoptText: vi.fn((_: unknown, text: string) => texts[text]),
    adoptElement: vi.fn((_: unknown, tag: string) => {
      const element = elements[tag]
      return element && { element, applied }
    }),
  })
  const options = (value: ReturnType<typeof adopt>) => value as unknown as RenderOptions

  it('should use the returned nodes and keep them where they are', () => {
    setup('<p>Hello</p>')
    const p = query('p')
    const text = p.firstChild as Text
    render(<p>Hello</p>, root, options(adopt({ p }, undefined, { Hello: text })))
    expect(root.innerHTML).toBe('<p>Hello</p>')
    expect(query('p')).toBe(p)
    expect(p.firstChild).toBe(text)
  })

  it('should add the props, the events and the ref to the returned element', () => {
    setup('<button></button>')
    const button = query('button')
    const onClick = vi.fn()
    const ref = { current: null }
    render(
      <button class='a' onClick={onClick} ref={ref}></button>,
      root,
      options(adopt({ button }))
    )
    button.click()
    expect(button.className).toBe('a')
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(ref.current).toBe(button)
  })

  it('should pass the parent, the tag, the props and the namespace', () => {
    setup('<svg><path></path></svg>')
    const svg = query('svg')
    const path = query('path')
    const fns = adopt({ svg, path })
    render(
      <svg>
        <path d='M0 0'></path>text
      </svg>,
      root,
      options(fns)
    )
    const ns = 'http://www.w3.org/2000/svg'
    expect(fns.adoptElement.mock.calls).toEqual([
      [root, 'svg', expect.anything(), ns],
      [svg, 'path', expect.objectContaining({ d: 'M0 0' }), ns],
    ])
    expect(fns.adoptText.mock.calls).toEqual([[svg, 'text']])
  })

  it('should not write the applied props, but write them on an update', async () => {
    setup('<input>')
    const input = query<HTMLInputElement>('input')
    input.value = 'typed'
    let setValue!: (value: string) => void
    const App = () => {
      const [value, set] = useState('')
      setValue = set
      return <input class='a' value={value} />
    }
    render(<App />, root, options(adopt({ input }, { value: '' })))
    expect(input.value).toBe('typed')
    expect(input.className).toBe('a')

    setValue('updated')
    await Promise.resolve()
    expect(query('input')).toBe(input)
    expect(input.value).toBe('updated')
  })

  it('should write all the props without applied', () => {
    setup('<input>')
    const input = query<HTMLInputElement>('input')
    input.value = 'typed'
    render(<input value='' />, root, options(adopt({ input })))
    expect(input.value).toBe('')
  })

  it('should subscribe to a signal when its value is applied', async () => {
    setup('<input>')
    const input = query<HTMLInputElement>('input')
    input.value = 'typed'
    const value = signal('')
    render(<input value={value} />, root, options(adopt({ input }, { value: '' })))
    expect(input.value).toBe('typed')
    value.value = 'updated'
    await Promise.resolve()
    expect(input.value).toBe('updated')
  })

  it('should subscribe to a signal of the returned text', async () => {
    setup('<p>0</p>')
    const p = query('p')
    const text = p.firstChild as Text
    const count = signal(0)
    render(<p>{count}</p>, root, options(adopt({ p }, undefined, { '0': text })))
    count.value = 1
    await Promise.resolve()
    expect(p.firstChild).toBe(text)
    expect(text.data).toBe('1')
  })

  it('should create a node when nothing is returned', () => {
    setup('')
    render(<p>Hello</p>, root, options(adopt({})))
    expect(root.innerHTML).toBe('<p>Hello</p>')
  })

  it('should append a created node to the end of the parent', () => {
    setup('<b></b><i></i>')
    render(
      <>
        <b></b>
        <u></u>
        <i></i>
      </>,
      root,
      options(adopt({ b: query('b'), i: query('i') }))
    )
    // To put it in order, insert a new node in adoptElement() and return it
    expect(root.innerHTML).toBe('<b></b><i></i><u></u>')
  })

  it('should not remove the nodes that are not returned', () => {
    setup('<p></p><hr>')
    render(<p></p>, root, options(adopt({ p: query('p') })))
    expect(root.innerHTML).toBe('<p></p><hr>')
  })

  it('should not be called for the nodes added in an update', async () => {
    setup('<button></button>')
    const button = query('button')
    const App = () => {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}></button>
          {open && <p>open</p>}
        </>
      )
    }
    const fns = adopt({ button })
    render(<App />, root, options(fns))
    const calls = fns.adoptElement.mock.calls.length
    button.click()
    await Promise.resolve()
    expect(root.innerHTML).toBe('<button></button><p>open</p>')
    expect(query('button')).toBe(button)
    expect(fns.adoptElement).toHaveBeenCalledTimes(calls)
    expect(fns.adoptText).not.toHaveBeenCalledWith(expect.anything(), 'open')
  })

  it('should not be used by another render() inside it', () => {
    setup('<p></p><i></i>')
    const other = document.createElement('div')
    const fns = adopt({ p: query('p'), i: query('i') })
    render(
      <>
        <p ref={() => render(<b></b>, other)}></p>
        <i></i>
      </>,
      root,
      options(fns)
    )
    expect(other.innerHTML).toBe('<b></b>')
    expect(fns.adoptElement.mock.calls.map(([, tag]) => tag)).toEqual(['p', 'i'])
  })

  it('should not be used by the next render() after an error', () => {
    setup('')
    const error = new Error('adopt')
    const fns = adopt({})
    fns.adoptElement.mockImplementationOnce(() => {
      throw error
    })
    expect(() => render(<p></p>, root, options(fns))).toThrow(error)
    render(<b></b>, root)
    expect(root.innerHTML).toBe('<b></b>')
    expect(fns.adoptElement).toHaveBeenCalledTimes(1)
  })
})
