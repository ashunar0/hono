# Give the existing DOM to `render()`: design notes

Notes for the prototype of `adoptText` and `adoptElement` (commits cb73339e and 61b73f8e). This file is in a separate commit, so it can be left out when the code is taken.

## Goal

Make hydration possible outside of Hono, with a small change in `hono/jsx/dom`. Hono only asks "is there already a node for this?". How to match the nodes, what to do at a mismatch, and how to keep what the user typed are all decided outside.

## Behavior

```ts
render(<App />, root, {
  adoptText: (parent, text) => textNode,
  adoptElement: (parent, tag, props, namespace) => ({ element, applied }),
})
```

- They are called right before a node is created in the first render. They are not called for the nodes added in later updates.
- A returned node is used and kept where it is. The props, the events and `ref` are set to it as usual.
- `applied` is the props that the element already has. They are not written in the first render, but they are updated as usual after that. If the value is a signal, it is still subscribed to.
- If nothing is returned, Hono creates the node and appends it to the end of `parent`.
- Hono does not remove the nodes in `root` that were not returned. The outside package does it.
- Without the options, `render()` works as before.

## Decisions

| Question                    | Decision                             | Reason                                                                                                                                           |
| --------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Where to put hydration      | Outside of Hono                      | The frameworks we looked at differ in what they do at a mismatch and with typed input. Hono does not have to choose one                          |
| How to pass the functions   | An object as the third argument      | More options can be added later. A bare function looks like the callback of the old `render()` of React                                          |
| One function or two         | Separate ones for texts and elements | With one function, the meaning of the arguments depends on whether `tag` is `undefined`. `react-reconciler` also has separate functions          |
| Can one be omitted          | No, both are required                | Only one of them is not useful for hydration                                                                                                     |
| What `adoptElement` returns | `{ element, applied }`               | In an array, `{ value: '' }` could be read as "set this value", but it means the opposite                                                        |
| Where a created node goes   | The end of `parent`                  | Only the outside package compares with the server's HTML, so only it knows the right place. To put a node in the middle, insert it and return it |

### Why `applied` is needed

Hono writes the initial `value` of an input even if it is the same. If the user is typing at that time, the text is lost, and the composition of an IME is broken. With `applied: { value: '' }`, the first write is skipped.

### What was not chosen: keeping the content of `Suspense`

If the server has already shown the content of a `Suspense` but `use()` is still waiting in the browser, the fallback is shown again, and the typed text in it is lost. Hono asks for the nodes after the build, so the outside package can see only the elements of the fallback.

React, Preact and Vue keep the server's content in this case. We also made a prototype that does it in the way of Preact v11, but did not choose it:

- It needs two more functions (what to keep while waiting, and how to resume).
- It needs marker comments around the content of `Suspense` in the server's HTML.
- `render()` grows by about 0.3 kB (gzip).
- It does not happen if the data is loaded on the server and given as props, or is ready before hydration.

The options are an object, so these functions can be added later if they are needed.

## The example of `hydrate()`

`experiments/jsx-hydrate/hydrate.ts` uses only `render()`. It is an example, not a proposal to add to Hono.

- **Mismatch**: looks for a later sibling with the same tag, and creates a node if there is none. Only the different nodes are replaced. Preact gave the same result in our comparison. React renders the whole root again.
- **Typed input**: the typed value is kept, and `input` and `change` events are dispatched so that the component knows it. React, Preact and Vue do not dispatch them. The downside is that the handlers of the user are called once more.
- **Clicks before the JS arrives**: not replayed.

Known limits:

- An attribute that only the server has is kept. React, Preact and Vue do the same.
- If the content of `<pre>` or `<textarea>` starts with a line break, a mismatch is reported, but the result is correct.

## Notes on the implementation

- With the options, the nodes are applied directly to the container. Without them, they are applied to a `DocumentFragment` as before.
- The options are kept in a variable of the module during the first render. It is restored in `finally`, so another `render()` inside it, or an error, does not use the wrong ones.

## What was checked

- The tests in `src/jsx` and the type check pass. The tests of the options are in `src/jsx/dom/adopt.test.tsx`. Deno and Bun were not tested.
- 34 cases of `Suspense` and `ErrorBoundary` in Chromium, Firefox and WebKit, with streaming (`experiments/jsx-hydrate/boundary-test.mjs`). The final page is correct in all of them. The limit of `Suspense` above is included as the expected result.
- The IME case was checked only in Chromium, by emulating the composition. A real IME was not tested.
- Size of `render` from `hono/jsx/dom` (gzip): 7117 B to 7197 B. With the example of `hydrate()`: 7993 B.
- 1000 rows in Chromium, without the options: 1.3 ms to create, before and after. 1.5 ms to update before, and 1.5 to 1.6 ms after.
