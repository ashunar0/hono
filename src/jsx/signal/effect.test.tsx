/** @jsxImportSource ../ */
import { JSDOM } from 'jsdom'
import { batch, effect, signal } from '.'
import { Suspense, render, use, useState } from '../dom'

describe('effect() in a component', () => {
  let root: HTMLElement
  let log: string[]
  beforeEach(() => {
    const dom = new JSDOM('<div id="root"></div>')
    global.document = dom.window.document
    global.HTMLElement = dom.window.HTMLElement
    global.SVGElement = dom.window.SVGElement
    global.Text = dom.window.Text
    root = document.getElementById('root') as HTMLElement
    log = []
  })
  const Log = ({ name, children }: { name: string; children?: any }) => {
    effect(() => {
      log.push(name)
      return () => log.push(`-${name}`)
    })
    return children
  }

  it('should see the element in the page in the first run, before render() returns', () => {
    const App = () => {
      const el = signal<HTMLElement | null>(null)
      effect(() => {
        log.push(`${el.value?.textContent} ${el.value?.isConnected}`)
      })
      return <p ref={el}>text</p>
    }
    render(<App />, root)
    expect(log).toEqual(['text true'])
  })

  it.each([
    ['re-rendered', true],
    ['updated directly', false],
  ])('should see the updated DOM when the text is %s', async (_, inBody) => {
    const count = signal(0)
    const App = () => {
      effect(() => {
        const value = count.value
        log.push(`${value} ${root.textContent}`)
        return () => log.push(`cleanup ${root.textContent}`)
      })
      return <p>{inBody ? count.value : count}</p>
    }
    render(<App />, root)
    count.value = 1
    count.value = 2
    expect(log).toEqual(['0 0'])
    await Promise.resolve()
    expect(log).toEqual(['0 0', 'cleanup 2', '2 2'])
  })

  it('should scroll to the end when a line is added (#5713)', () => {
    const lines = signal(['a'])
    const App = () => {
      const box = signal<HTMLElement | null>(null)
      effect(() => {
        log.push(`${lines.value.length} lines, ${box.value!.childNodes.length} elements`)
      })
      return (
        <div ref={box}>
          {lines.value.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )
    }
    render(<App />, root)
    batch(() => {
      lines.value = ['a', 'b']
    })
    expect(log).toEqual(['1 lines, 1 elements', '2 lines, 2 elements'])
  })

  it('should run the effects of the children first, with and without elements', () => {
    render(
      <Log name='a'>
        <div>
          <Log name='b'>
            <Log name='c'>
              <p>
                <Log name='d' />
              </p>
            </Log>
          </Log>
        </div>
      </Log>,
      root
    )
    expect(log).toEqual(['d', 'c', 'b', 'a'])
  })

  it('should keep the order when the effects run again', () => {
    const count = signal(0)
    const Child = () => {
      effect(() => void log.push(`child ${count.value}`))
      return <p />
    }
    const Parent = () => {
      effect(() => void log.push(`parent ${count.value}`))
      return <Child />
    }
    render(<Parent />, root)
    for (const n of [1, 2]) {
      batch(() => void (count.value = n))
    }
    expect(log).toEqual(['child 0', 'parent 0', 'child 1', 'parent 1', 'child 2', 'parent 2'])
  })

  it('should run the effects of an added child before the ones that run again', () => {
    const show = signal(false)
    const Parent = () => {
      effect(() => void log.push(`parent ${show.value}`))
      return <div>{show.value && <Log name='child' />}</div>
    }
    render(<Parent />, root)
    batch(() => void (show.value = true))
    expect(log).toEqual(['parent false', 'child', 'parent true'])
  })

  it('should run the child first also if it subscribed after the parent', () => {
    const show = signal(false)
    const count = signal(0)
    const Child = () => {
      effect(() => void log.push(`child ${count.value}`))
      return <p />
    }
    const Middle = () => <div>{show.value && <Child />}</div>
    const Parent = () => {
      effect(() => void log.push(`parent ${count.value}`))
      return <Middle />
    }
    render(<Parent />, root)
    batch(() => void (show.value = true))
    batch(() => void (count.value = 1))
    expect(log).toEqual(['parent 0', 'child 0', 'child 1', 'parent 1'])
  })

  it('should run the effect of a component added by a signal or by useState', async () => {
    const show = signal(false)
    let setShow: (v: boolean) => void = () => {}
    const App = () => {
      const [s, set] = useState(false)
      setShow = set
      return (
        <div>
          {show.value && <Log key='signal' name='signal' />}
          {s && <Log key='state' name='state' />}
        </div>
      )
    }
    render(<App />, root)
    batch(() => void (show.value = true))
    expect(log).toEqual(['signal'])
    setShow(true)
    await Promise.resolve()
    expect(log).toEqual(['signal', 'state'])
    batch(() => void (show.value = false))
    expect(log).toEqual(['signal', 'state', '-signal'])
  })

  it('should run in a shadow root', () => {
    const shadow = root.attachShadow({ mode: 'open' })
    const show = signal(false)
    const App = () => <div>{show.value && <Log name='a' />}</div>
    render(<App />, shadow)
    batch(() => void (show.value = true))
    expect(log).toEqual(['a'])
  })

  it('should run after render() in batch()', () => {
    batch(() => {
      render(<Log name='a' />, root)
      expect(log).toEqual([])
    })
    expect(log).toEqual(['a'])
  })

  it('should run once for the component next to a suspended one', async () => {
    let resolve: (v: string) => void = () => {}
    const promise = new Promise<string>((r) => (resolve = r))
    const Wait = () => <b>{use(promise)}</b>
    render(
      <Suspense fallback={<Log name='fallback' />}>
        <Log name='next' />
        <Wait />
      </Suspense>,
      root
    )
    expect(log).toEqual(['fallback'])
    resolve('ok')
    await vi.waitFor(() => expect(root.innerHTML).toBe('<b>ok</b>'))
    expect(log.filter((l) => l === 'next')).toHaveLength(1)
    expect(log).toContain('-fallback')
  })

  it('should update the DOM again if the effect writes to a signal', () => {
    const App = () => {
      const el = signal<HTMLElement | null>(null)
      const length = signal(0)
      effect(() => {
        length.value = el.value!.querySelector('i')!.textContent!.length
      })
      return (
        <p ref={el}>
          <i>text</i>
          {length}
        </p>
      )
    }
    render(<App />, root)
    expect(root.innerHTML).toBe('<p><i>text</i>4</p>')
  })

  describe('ref with a signal', () => {
    it('should follow the element, and not run the effect by a re-render', () => {
      const show = signal(true)
      const other = signal(0)
      const App = () => {
        const el = signal<HTMLElement | null>(null)
        effect(() => void log.push(el.value ? el.value.tagName : 'null'))
        return <div title={`${other.value}`}>{show.value && <p ref={el}>text</p>}</div>
      }
      render(<App />, root)
      batch(() => void (other.value = 1))
      expect(log).toEqual(['P'])
      batch(() => void (show.value = false))
      batch(() => void (show.value = true))
      expect(log).toEqual(['P', 'null', 'P'])
    })

    it('should not be rendered on the server', () => {
      expect((<p ref={signal(null)}>text</p>).toString()).toBe('<p>text</p>')
    })
  })
})
