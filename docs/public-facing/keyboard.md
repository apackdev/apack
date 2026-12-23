# Keyboard

What a mouse does in the app's surfaces has a key as well: opening a context menu, moving an item, selecting several,
closing a tab. The first half of this page is those keys; the second is how a pack's own surface gets them.

The keys act on the item with the focus, which Tab and Shift+Tab move. The app's own hotkeys (switching surface, showing
the panel) are in Settings, and none of the keys here is one of them.

## Keys

| Key | Where | What it does |
|---|---|---|
| Shift+F10, or the Menu key | anything with a context menu | Opens its menu, as a right click does |
| Up, Down, Enter, Escape | an open menu | Moves between its items, presses one, closes the menu |
| Cmd or Ctrl+Enter | a list where several items can be selected | Selects this item beside the others, or takes it out, as a Cmd or Ctrl click does |
| Shift+Enter | the same lists | Selects from the last item selected to this one, as a Shift click does |
| Alt+Left, Alt+Right | a tab, or a card on the thread board | Moves the tab along its bar or in its group; moves the card to the column beside |
| Alt+Up, Alt+Down | a note, a task, or the grip of a project, a quick prompt or a run script | Moves it up or down its list |
| Alt+Left, Alt+Right | a note or a task in a tree | Moves it out of the note it is under, or under the one above it |
| Delete, or Backspace | a tab | Closes it |

After a move or a close the focus stays where the work is: on the item moved, or on the tab beside the one closed. A
screen reader is told where the item went ("Groceries, 2 of 5").

An open menu gives the focus back to what it was opened from. Mac keyboards have no Menu key, and their F10 needs Fn
held as well unless the function keys are set to work as function keys.

Some surfaces have more:

| Key | Where | What it does |
|---|---|---|
| Shift+Up, Shift+Down | the file explorer, the library | Selects more or fewer items, from where the selection started |
| Cmd or Ctrl+Up, Cmd or Ctrl+Down | the file explorer | Moves to a file without selecting it, for Cmd or Ctrl+Enter |
| Delete, or Backspace | the file explorer | Asks whether to delete the item with the focus, whatever else is selected |
| Cmd or Ctrl+Down | the library | Opens the item selected |
| Cmd or Ctrl+Enter | the browser's address bar | Opens the address in a tab of its own |
| Escape | the chat | Closes what is open, and pauses the agent when nothing is |

To put several files, library items or threads somewhere, select them and open the menu of the place they go: it offers
to move what is selected there. The menu of a code tab that is a preview keeps it open.

Escape does one thing at a press. A menu, a picker or a search that is open takes it, and the agent goes on working. In
the message box the first press lets Tab leave the editor, and the second pauses the agent.

## In a pack's surface

Two of these need nothing from a surface:

- **A context menu opens from the keyboard when its trigger holds something that can have the focus.** The window sends
  a `contextmenu` event to the focused element, so reka-ui's `ContextMenuTrigger` and a `@contextmenu` handler both
  hear it. Give a row a button with the item's name in it, or a `tabindex`. A tree that keeps the focus itself and
  names its current item with `aria-activedescendant` gets the event on that item.
- **A list whose items select on Cmd and Shift clicks selects from the keyboard** when the item's name is a button that
  runs the same handler.

The rest are composables and components of `@apackdev/ui`:

| Import | Use it for |
|---|---|
| `useMoveKeys` from `@apackdev/ui/composables/useMoveKeys` | Alt and the arrows on an item that can be dragged. It keeps the focus on the item and says its new place |
| `ReorderHandle` from `@apackdev/ui/design/ReorderHandle` | The grip of a row in a [vue-arrange](https://github.com/vuereka/vue-arrange) list, for the mouse and the keys |
| `useTabKeys` from `@apackdev/ui/composables/useTabKeys` | A bar of tabs: Alt with Left or Right, and Delete |
| `useContextMenu` from `@apackdev/ui/composables/useContextMenu` | A menu drawn by hand, opened by a right click |
| `usePopupKeys` from `@apackdev/ui/composables/usePopupKeys` | Any other popup drawn by hand: Escape closes it, and the arrows move between a menu's buttons |
| `announce` from `@apackdev/ui/composables/announce` | Saying to a screen reader what only shows on the screen |

A list that can be reordered:

```vue
<template>
  <div v-for="feed in feeds" :key="feed.id" @keydown="onMoveKey($event, feed.id)">
    <button type="button" :data-feed="feed.id" :aria-keyshortcuts="shortcuts">{{ feed.title }}</button>
  </div>
</template>

<script setup lang="ts">
import { placeIn, stepIn, useMoveKeys } from '@apackdev/ui/composables/useMoveKeys'

const props = defineProps<{ feeds: { id: string; title: string }[] }>()
const emit = defineEmits<{ move: [id: string, toIndex: number] }>()

const ids = () => props.feeds.map((feed) => feed.id)

function step(id: string, by: number) {
  const to = stepIn(ids(), id, by)
  if (to === undefined) return false
  emit('move', id, to)
}

const { onMoveKey, shortcuts } = useMoveKeys<string>({
  moves: { ArrowUp: (id) => step(id, -1), ArrowDown: (id) => step(id, 1) },
  placeOf: (id) => placeIn(ids(), id),
  nameOf: (id) => props.feeds.find((feed) => feed.id === id)?.title ?? '',
  controlOf: (id) => document.querySelector<HTMLElement>(`[data-feed="${id}"]`),
})
</script>
```

**A handler that uses Escape says so**: it calls `preventDefault()` on the event, or stops it. The chat pauses the agent
on an Escape nothing used, so one that is used in silence does two things at once. reka-ui's menus and dialogs and
`usePopupKeys` are heard already.
