/** @jsxImportSource ../ */
import { JSDOM } from 'jsdom'
import { batch, effect, signal } from '.'
import { ErrorBoundary, Suspense, createContext, render, useContext } from '../dom'

describe('an error thrown in effect()', () => {
  let root: HTMLElement
  beforeEach(() => {
    const dom = new JSDOM('<div id="root"></div>')
    global.document = dom.window.document
    global.HTMLElement = dom.window.HTMLElement
    global.SVGElement = dom.window.SVGElement
    global.Text = dom.window.Text
    root = document.getElementById('root') as HTMLElement
  })
  const Bad = ({ message = 'bad' }: { message?: string }) => {
    effect(() => {
      throw new Error(message)
    })
    return <p>body</p>
  }

  it('should render the fallback, and keep the outside working', () => {
    const count = signal(0)
    const onError = vi.fn()
    render(
      <div>
        <ErrorBoundary fallback={<i>fallback</i>} onError={onError}>
          <Bad />
        </ErrorBoundary>
        <b>{count}</b>
      </div>,
      root
    )
    expect(root.innerHTML).toBe('<div><i>fallback</i><b>0</b></div>')
    expect(onError).toHaveBeenCalledTimes(1)
    batch(() => void (count.value = 1))
    expect(root.innerHTML).toBe('<div><i>fallback</i><b>1</b></div>')
  })

  it('should pass through Suspense', () => {
    render(
      <ErrorBoundary fallback={<i>fallback</i>}>
        <Suspense fallback='loading'>
          <Bad />
        </Suspense>
      </ErrorBoundary>,
      root
    )
    expect(root.innerHTML).toBe('<i>fallback</i>')
  })

  it('should go to the outer boundary if the fallback also throws', () => {
    render(
      <ErrorBoundary fallbackRender={(e) => <i>outer {e.message}</i>}>
        <ErrorBoundary fallback={<Bad message='second' />}>
          <Bad />
        </ErrorBoundary>
      </ErrorBoundary>,
      root
    )
    expect(root.innerHTML).toBe('<i>outer second</i>')
  })

  it('should work for a component added later, also after a re-render in between', () => {
    const show = signal(false)
    const other = signal(0)
    const Inner = () => (
      <div>
        {other.value}
        {show.value && <Bad />}
      </div>
    )
    const Middle = () => <section title={`${other.value}`}>{<Inner />}</section>
    render(
      <ErrorBoundary fallback={<i>fallback</i>}>
        <Middle />
      </ErrorBoundary>,
      root
    )
    batch(() => void (other.value = 1))
    expect(root.innerHTML).toBe('<section title="1"><div>1</div></section>')
    batch(() => void (show.value = true))
    expect(root.innerHTML).toBe('<i>fallback</i>')
  })

  it('should give the context to the fallback', () => {
    const Ctx = createContext('default')
    const Fallback = () => <i>{useContext(Ctx)}</i>
    render(
      <Ctx.Provider value='given'>
        <ErrorBoundary fallback={<Fallback />}>
          <Bad />
        </ErrorBoundary>
      </Ctx.Provider>,
      root
    )
    expect(root.innerHTML).toBe('<i>given</i>')
  })

  it('should clean up the effects that already ran in the boundary', () => {
    const count = signal(0)
    const log: string[] = []
    const Good = () => {
      effect(() => {
        log.push(`run ${count.value}`)
        return () => log.push('cleanup')
      })
      return <p>good</p>
    }
    render(
      <ErrorBoundary fallback={<i>fallback</i>}>
        <Good />
        <Bad />
      </ErrorBoundary>,
      root
    )
    expect(log).toEqual(['run 0', 'cleanup'])
    batch(() => void (count.value = 1))
    expect(log).toEqual(['run 0', 'cleanup'])
  })

  describe('when it runs again', () => {
    const count = signal(0)
    beforeEach(() => {
      count.value = 0
    })
    const BadAt1 = ({ inCleanup }: { inCleanup?: boolean }) => {
      effect(() => {
        const value = count.value
        if (!inCleanup && value === 1) {
          throw new Error('bad')
        }
        return () => {
          if (inCleanup && count.peek() === 1) {
            throw new Error('bad')
          }
        }
      })
      return <p>body</p>
    }

    it.each([
      ['the effect', false],
      ['the cleanup', true],
    ])('should render the fallback for %s', (_, inCleanup) => {
      const onError = vi.fn()
      render(
        <div>
          <ErrorBoundary fallback={<i>fallback</i>} onError={onError}>
            <BadAt1 inCleanup={inCleanup} />
          </ErrorBoundary>
          <b>{count}</b>
        </div>,
        root
      )
      expect(root.innerHTML).toBe('<div><p>body</p><b>0</b></div>')
      batch(() => void (count.value = 1))
      expect(root.innerHTML).toBe('<div><i>fallback</i><b>1</b></div>')
      batch(() => void (count.value = 2))
      expect(root.innerHTML).toBe('<div><i>fallback</i><b>2</b></div>')
      expect(onError).toHaveBeenCalledTimes(1)
    })

    it('should handle it also when the component is re-rendered by the same signal', () => {
      const Both = () => {
        effect(() => {
          if (count.value === 1) {
            throw new Error('bad')
          }
        })
        return <p>{count.value}</p>
      }
      render(
        <ErrorBoundary fallback={<i>fallback</i>}>
          <Both />
        </ErrorBoundary>,
        root
      )
      batch(() => void (count.value = 1))
      expect(root.innerHTML).toBe('<i>fallback</i>')
    })

    it('should throw and keep the DOM without a boundary', () => {
      render(<BadAt1 />, root)
      expect(() => batch(() => void (count.value = 1))).toThrow('bad')
      expect(root.innerHTML).toBe('<p>body</p>')
    })
  })

  it('should throw from render() without a boundary', () => {
    expect(() => render(<Bad />, root)).toThrow('bad')
  })
})
