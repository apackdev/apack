import { onMounted, ref, watch } from 'vue'
import { announce, announcementRegion } from './announce.ts'

export type MoveKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'

export interface MoveKeysOptions<Id> {
  /** What each arrow held with Alt does to an item. It answers false when the item has nowhere to go that way */
  moves: Partial<Record<MoveKey, (id: Id) => boolean | void>>
  /** Where an item is, in the words that say it: "2 of 5". It is read again whenever what it reads changes */
  placeOf: (id: Id) => string | undefined
  nameOf: (id: Id) => string
  /** The control of an item to focus when moving it drew another in place of the one that had the focus */
  controlOf?: (id: Id) => HTMLElement | null | undefined
}

const isTypedIn = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]') !== null

/** The place of an item in its list, as it is said */
export const placeIn = <Id>(list: readonly Id[], id: Id): string | undefined => {
  const index = list.indexOf(id)
  return index === -1 ? undefined : `${index + 1} of ${list.length}`
}

/** The index `by` steps from an item's own, or undefined past either end */
export const stepIn = <Id>(list: readonly Id[], id: Id, by: number): number | undefined => {
  const from = list.indexOf(id)
  const to = from + by
  return from === -1 || to < 0 || to >= list.length ? undefined : to
}

/** A list with the item at `from` at `to` instead */
export function moved<Item>(list: readonly Item[], from: number, to: number): Item[] {
  const items = [...list]
  items.splice(to, 0, ...items.splice(from, 1))
  return items
}

/**
 * Keys that move an item where the mouse drags it: Alt with an arrow, for the item the focus is in. `onMoveKey` hears a
 * key anywhere in the item, and leaves alone one typed in a field, where Alt with an arrow moves the cursor.
 *
 * The item keeps the focus and its new place is said to a screen reader, once it is there: a move the backend makes
 * shows when the answer comes, and one that is refused says nothing.
 */
export function useMoveKeys<Id extends string | number>({ moves, placeOf, nameOf, controlOf }: MoveKeysOptions<Id>) {
  const moving = ref<{ id: Id; from: string | undefined; focused: Element | null }>()

  const say = (id: Id) => announce([nameOf(id), placeOf(id)].filter(Boolean).join(', '))

  function onMoveKey(event: KeyboardEvent, id: Id) {
    const move = moves[event.key as MoveKey]
    if (!move || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || isTypedIn(event.target)) return
    event.preventDefault()
    event.stopPropagation()
    // A key held down waits for the item to be where the last one put it
    if (event.repeat && moving.value) return
    const from = placeOf(id)
    const focused = document.activeElement
    if (move(id) === false) say(id)
    else moving.value = { id, from, focused }
  }

  watch(() => moving.value && placeOf(moving.value.id as Id), (place) => {
    const { id, from, focused } = moving.value ?? {}
    if (id === undefined || place === undefined || place === from) return
    moving.value = undefined
    // Moving an element in the page takes the focus from it, and only that: the user may have gone elsewhere since
    if (document.activeElement === document.body) {
      const control = focused?.isConnected ? focused : controlOf?.(id as Id)
      if (control instanceof HTMLElement) control.focus()
    }
    say(id as Id)
  }, { flush: 'post' })

  onMounted(announcementRegion)

  /** For `aria-keyshortcuts` on the control the keys work from */
  const shortcuts = Object.keys(moves).map((key) => `Alt+${key}`).join(' ')

  return { onMoveKey, shortcuts }
}
