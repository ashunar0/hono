// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import { Hono } from 'hono'
import { renderToReadableStream } from 'hono/jsx/streaming'
import { apps } from './boundary-app'

const Page = ({ children }) => (
  <html>
    <body>
      {/* so that the browsers do not wait for more bytes */}
      <div hidden>{'x'.repeat(4096)}</div>
      <div id='root'>{children}</div>
      <script src='/client.js'></script>
    </body>
  </html>
)
export const createApp = (dataOf) =>
  new Hono().get('/:mode/:app', (c) => {
    const page = <Page>{apps[c.req.param('app')](dataOf(c.req.query('id')))}</Page>
    return c.req.param('mode') === 'stream'
      ? c.body(renderToReadableStream(page), 200, { 'content-type': 'text/html; charset=utf-8' })
      : c.html(page)
  })
