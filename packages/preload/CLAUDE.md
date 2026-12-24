# @app/preload

The script every window of the app loads before its page, and the page's only way to Electron: one object,
`window.electronAPI` (`src/index.ts`).

- **It can load `electron` and nothing else.** Windows run in Chromium's sandbox, where any other import throws as this
  script starts and leaves the page without a bridge. The build refuses one.
- **Every pack's frontend can reach what is here**, because it runs in the same page. So there is one global and no
  second one, and no address and no credential is on it. What stops a listener answers nothing: Electron's own answer
  there is the page's whole reach into the main process.
- **Never run bare `tsc` here.** Given a file, it ignores `noEmit` and writes `.js` beside the sources, where git hides
  it. `npm run typecheck:preload` checks the types.

## A new member

The compiler holds these three to each other:

1. Declare it on `_HostBridge` (`packages/sdk/src/fe/electron-api.ts`). `PackFacingBridge` is that type without what
   only the app calls: who calls a member decides whether it is left out there.
2. Give it a channel in `src/ipc.ts`, and expose it in `src/index.ts` within the one literal that
   `satisfies _HostBridge`. A group taken out into a constant of its own could hold a member nobody declared.
3. Answer it in main, in the module whose work it is ([main](../main/CLAUDE.md)).

A member that nothing calls goes, with its handler. Leaving one out of `PackFacingBridge` only stops telling pack
authors about it: their code still reaches it at run time, and closing that is [an open
goal](../../docs/goals/goal-pack-security-isolation.md). The bridge is declared optional, since a page outside Electron
has none: write `window.electronAPI?.`.

## The two members that carry a port

- `backendPort` is the window's end of its connection to the backend. It is asked for when the page connects, keeps what
  arrives before anybody listens, and has one listener. A backend that starts again brings another port.
- `terminal.views` is a connection to the terminal broker, whose socket is main's. Neither end sends more than the other
  has taken in (`src/port-bytes.ts`, which main uses too), because a port keeps what isn't read, without a limit.

## Specs

`tests/electron-stub.ts` stands in for Electron. The bridge is made as the module loads, so a case takes the stub and
the bridge from one fresh load (`load()`, `tests/bridge.spec.ts`). They hold what is said above and not each channel:
the types of `src/ipc.ts` hold those on both sides.
