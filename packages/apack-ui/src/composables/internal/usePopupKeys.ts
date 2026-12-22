import { onScopeDispose, watch } from 'vue'

interface PopupKeys {
  isOpen: () => boolean
  close: () => void
  /** The popup's element when it is a menu, whose buttons the arrow keys move between */
  menu?: () => HTMLElement | null | undefined
}

/**
 * The keys a popup drawn by hand answers to while it is open: Escape closes it, and the arrows walk a menu's buttons.
 *
 * It listens ahead of everything else and keeps the keys it uses, so Escape closes the menu and not the dialog behind
 * it, and an arrow moves into a menu opened over an editor rather than moving the editor's cursor. A popup used from
 * the keyboard gives the focus back when it closes.
 */
export function usePopupKeys({ isOpen, close, menu }: PopupKeys) {
  let focusedBefore: Element | null = null
  let usedKeys = false

  function onKeydown(event: KeyboardEvent) {
    if (event.isComposing) return
    if (event.key === 'Escape') {
      close()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const items = Array.from(menu?.()?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])
      if (items.length === 0) return
      const focused = items.indexOf(document.activeElement as HTMLElement)
      const down = event.key === 'ArrowDown'
      const next = focused < 0 ? (down ? 0 : items.length - 1) : focused + (down ? 1 : -1)
      items[(next + items.length) % items.length].focus()
    } else {
      return
    }
    usedKeys = true
    event.preventDefault()
    event.stopPropagation()
  }

  const stopListening = () => window.removeEventListener('keydown', onKeydown, true)

  watch(isOpen, (open) => {
    if (open) {
      focusedBefore = document.activeElement
      usedKeys = false
      window.addEventListener('keydown', onKeydown, true)
      return
    }
    stopListening()
    // The browser drops the focus on the body when the element that had it is removed
    if (usedKeys && document.activeElement === document.body && focusedBefore instanceof HTMLElement) focusedBefore.focus()
    focusedBefore = null
  }, { flush: 'post' })

  onScopeDispose(stopListening)
}
