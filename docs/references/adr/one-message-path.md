# One path for messages between a window and the backend

Status: accepted, 2026-12-23.

## Context

A window and the backend had three ways to talk. A window put its question on the bus, and the answer came back as a message of
its own, which the window matched to its question by an id. A second protocol beside it on the same port carried what the app
itself does: packs, settings, secrets. And the link under both could carry a question and its answer directly, which one request
used. So a refusal, a cancellation, a lost connection and the order of messages each had to be made right three times, and every
event type that was an answer had to say which question it answered.

## Decision

- **A connection carries one link**, a window's port and a local tool's socket alike. `tell` sends an event, `ask` asks a
  feature by name with one object, and `follow` gives a view's result now and after each commit that changes it.
- **An ask is a call.** Its progress and its one outcome go to whoever asked and to nobody else, and whoever stops waiting ends
  the work. A feature answers with a command, or its system answers. The backend's own asks are calls too. An answer is never an
  event, so no event carries an id to match it by.
- **The app's own features are asked and followed like a pack's**, as `host/<feature>`: `host/packs`, `host/settings`,
  `host/secrets` and the rest.
- **A message is `{ to, event, by? }`.** `by` only names the sender in the report of a message that nothing took. The backend
  names the connection a message came by, so no window can say it is another one.
- **What one link carries arrives in order**, and an answer waits until the views that window follows show what was committed
  before it.
- **The value of a secret travels in an ask marked private**, which no log and no trace holds, and never in an answer.

## What it gives up

- A surface can't take the answer to its ask as an event. It awaits the outcome, or names the ask in its machine's `calls`.
- Nothing at run time stops a pack's code from changing the settings of another pack: the generated types alone refuse it. The
  credentials that did guarded code that shares the window with whoever holds them. Keeping packs apart is
  [a goal of its own](../../goals/goal-pack-security-isolation.md).

## When to look at it again

A window on another machine would put the same link over a WebSocket, which changes none of this. A sender that must not wait for
the views, or that needs an order across two connections, would.
