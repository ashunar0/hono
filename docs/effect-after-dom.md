# Run `effect()` in a component after the DOM is updated: design notes

Notes for the prototype in https://github.com/honojs/hono/issues/5713 (commits c66d02b5 and b91c3f44). This file is in separate commits, so it can be left out when the code is taken.

## Behavior

|                     | `effect()`                                                                            |
| ------------------- | ------------------------------------------------------------------------------------- |
| First run           | Right after the elements are added to the page, before `render()` returns             |
| Updates             | Right after the DOM is updated, before the browser paints                             |
| Order               | Children before their parent. The order between siblings is not guaranteed            |
| Cleanup             | Right before the next run. On unmount, after the elements are removed from the page   |
| Errors              | Given to the closest `ErrorBoundary`, in the first run and in re-runs. Thrown if none |
| Outside a component | Not changed. It runs immediately                                                      |

`ref` also accepts a signal. The element is written to it on mount, and `null` on unmount.

## Comparison with other frameworks

The results of running equivalent code in jsdom.

|                                     | DOM seen after an update | Order                  | Error in the first run | Error in a re-run |
| ----------------------------------- | ------------------------ | ---------------------- | ---------------------- | ----------------- |
| Hono 5.0.3                          | **Before the update**    | Parent, then child     | Caught                 | Not caught        |
| **This prototype**                  | After the update         | Child, then parent     | Caught                 | Caught            |
| Preact `useSignalEffect`            | After the update         | Child, then parent (*) | Caught                 | Not caught        |
| React `useEffect`                   | After the update         | Child, then parent     | Caught                 | Caught            |
| Vue `watchEffect` (`flush: 'post'`) | After the update         | Parent, then child     | Caught                 | Caught            |
| Solid 2.0 `createEffect`            | After the update         | Parent, then child     | Caught                 | Caught            |

"Caught" means that the error reaches the equivalent of `ErrorBoundary`.

(*) In Preact, if a child is added in an update, its effect runs after the effect of the parent that runs again in the same update. In React and this prototype, the child is first also in this case.

- All of them except Hono run the effect after the DOM is updated.
- The order is not the same everywhere. Hono runs a component again on updates like React, so the prototype follows the order of React.
- Preact does not catch an error in a re-run because its signals are a separate package, and the re-run does not go through the error handling of Preact itself. Hono has its own signals, so there is no reason to follow this.

Versions: Preact 11.3.0 (`@preact/signals` 2.12.0), React 19.3.1, Vue 3.5.48, Solid 2.0.5

## Reasons

- **Before the paint**: if the effect ran after the paint, the page could be visible for a moment before it is scrolled. The downside is that heavy work in an effect delays the paint.
- **Children first**: a child can call `showModal()` in its effect, and then the parent can focus an input in the dialog.
- **Errors in re-runs**: it is hard to expect that only the first run is caught.
- **No `ref()`**: `signal()` is kept across re-renders, so it can hold the element.

## Notes on the implementation

- An effect is queued when the component is applied, not when it is built. A component next to a suspended one may be built and then thrown away. If its effect were queued in the build, it would run and never be disposed.
- The queue is flushed at the end of `renderNode()` and `updateSync()`. Do not decide it by checking if the container is a `DocumentFragment`. A shadow root has the same `nodeType`, so the effects would not run in it.
- The effects that update the DOM (re-renders, texts and attributes) are all run before the effects in components.
- The effects in components are sorted by the depth of the component, deeper first. The order in which they are queued is not enough. A child added in an update is queued after the effect of its parent, and a child may subscribe to a signal after its parent. c66d02b5 had this problem, and b91c3f44 fixed it.
- Each node keeps its closest error boundary (`b`). `DOM_STASH[3]` is not enough, because it can be lost when a component between them is re-rendered.
- `Suspense` rethrows anything other than a promise, so the boundaries are followed outward until one handles the error.

## Other changes in behavior

- The first call of `subscribe()` in a component is also after the DOM is updated, because it is an effect.
- If a component throws while rendering, its effects do not run. Before, they ran once.

## What was checked

- The tests for Node.js and Bun pass. The main cases were also checked in Chromium, Firefox and WebKit. Deno was not tested.
- 1000 components with an effect in jsdom: about 2.3 ms to 2.8 ms to create, and about 0.84 ms to 0.60 ms to update.
- Size of `render` and signals: 8753 B to 9093 B (gzip).
- The tests are in `src/jsx/signal/effect.test.tsx` and `src/jsx/signal/effect-error.test.tsx`.
