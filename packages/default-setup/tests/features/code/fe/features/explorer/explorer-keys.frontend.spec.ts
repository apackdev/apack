// The file tree used from the keyboard, over the explorer's own state
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

it('unfolds and folds a folder with Space', async () => {
  const unfolded = () => document.getElementById(tree().getAttribute('aria-activedescendant')!)?.closest('[aria-expanded]')?.getAttribute('aria-expanded')
  await press('ArrowDown')
  await press(' ')
  await h.latestAsk('explorer.LIST_FILES').answer({ path: '/work/src', files: [] })
  await vi.waitFor(() => expect(unfolded()).toBe('true'))
  await press(' ')
  expect(unfolded()).toBe('false')
})

describe('deleting', () => {
  /** Opens files and types into the ones in `edited` */
  async function open(paths: string[], edited: string[]) {
    for (const path of paths) {
      h.sys.send(h.childHandle('explorer') as never, { type: 'explorer.OPEN_FILE', path } as never)
      await h.latestAsk('explorer.READ_FILE').answer({ path, content: 'saved', encoding: 'utf-8', size: 5 })
      h.send({ type: 'PROMOTE_PREVIEW_TAB', path })
    }
    for (const path of edited) h.send({ type: 'UPDATE_TAB_CONTENT', path, content: 'typed' })
  }
  const asked = async () => {
    await press('Delete')
    return (await vi.waitFor(() => document.querySelector<HTMLElement>('[role="dialog"]')!.textContent))!
  }

  it('a folder names the files in it that are open with text nobody saved', async () => {
    await open(['/work/src/a.ts', '/work/src/deep/a.ts', '/work/src/b.ts', '/work/srcs.ts'], ['/work/src/a.ts', '/work/src/deep/a.ts', '/work/srcs.ts'])
    tree().focus()
    await press('ArrowDown')

    const question = await asked()

    expect(question).toContain("delete 'src'")
    expect(question).toContain('2 files are open with changes that are not saved, and they are lost with them: a.ts, deep/a.ts.')
  })

  it('says nothing of tabs when every one is saved', async () => {
    await open(['/work/src/a.ts'], [])
    tree().focus()
    await press('ArrowDown')

    expect(await asked()).not.toContain('not saved')
  })
})
