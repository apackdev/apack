// The file tree used from the keyboard, over the explorer's own state
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing'
import { bindSettings } from '#generated/settings-fe.ts'
import { provide } from '#generated/state-fe.ts'
import codeState from '#features/code/fe/state.ts'
import ExplorerPanel from '#features/code/fe/features/explorer/ExplorerPanel.vue'
import { mount, press, unmountAll } from '../../../../../_support/page.ts'
import { startMachine } from '../../_support/asks.ts'

const started = () => startMachine(codeState, { id: 'default-setup/code' })
let h: ReturnType<typeof started>
let settings: ReturnType<typeof bindSettings>
const tree = () => document.querySelector<HTMLElement>('[role="tree"]')!
/** The item the tree says the keys are on, by the name it shows */
const current = () => document.getElementById(tree().getAttribute('aria-activedescendant') ?? '')?.textContent?.trim()

beforeEach(async () => {
  startFeTestRuntime()
  settings = bindSettings(fakeSettings())
  settings.activate()
  // What a browser has and jsdom does not
  vi.stubGlobal('CSS', { escape: (text: string) => text })
  Element.prototype.scrollIntoView = () => {}
  h = started()
  h.send({ type: 'SURFACE_STARTED', ownsAppLayout: true })
  await h.latestAsk('GET_CODE_START').answer({ baseDirectory: '/work' })
  await h.latestAsk('explorer.LIST_FILES').answer({ path: '/work', files: [
    { name: 'src', path: '/work/src', type: 'directory' }, { name: 'a.ts', path: '/work/a.ts', type: 'file' },
  ] })
  await mount(ExplorerPanel, {}, (app) => provide(app, h.sys))
  tree().focus()
})
afterEach(() => {
  unmountAll()
  h.stop()
  settings.dispose()
  stopFeTestRuntime()
  vi.unstubAllGlobals()
})

it('says which item the arrows are on, and opens a file with Space', async () => {
  await press('ArrowDown')
  expect(current()).toBe('src')
  await press('ArrowDown')
  expect(current()).toBe('a.ts')
  await press(' ')
  expect(h.asksOf('explorer.READ_FILE').map((ask) => ask.event.path)).toEqual(['/work/a.ts'])
})

it('clears the selection on Escape, and leaves Escape to the rest of the window when nothing is selected', async () => {
  await press('ArrowDown')
  expect(await press('Escape')).toBe(true)
  expect(document.querySelector('[role="treeitem"][aria-selected="true"]')).toBeNull()
  expect(await press('Escape')).toBe(false)
})

it('unfolds and folds a folder with Space', async () => {
  const unfolded = () => document.getElementById(tree().getAttribute('aria-activedescendant')!)?.closest('[aria-expanded]')?.getAttribute('aria-expanded')
  await press('ArrowDown')
  await press(' ')
  await h.latestAsk('explorer.LIST_FILES').answer({ path: '/work/src', files: [] })
  await vi.waitFor(() => expect(unfolded()).toBe('true'))
  await press(' ')
  expect(unfolded()).toBe('false')
})
