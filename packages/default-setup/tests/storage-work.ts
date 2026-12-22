import { TestRunner } from 'vitest'

/** One operation on a fresh fixture. Vitest carries the counts to the storage reporter with the test verdict. */
export function recordStorageWork(name: string, counts: Readonly<Record<string, number>>): void {
  const test = TestRunner.getCurrentTest()
  if (!test) throw new Error('Storage measurements belong to a running test')
  const meta = test.meta as { storageWork?: Record<string, Readonly<Record<string, number>>> }
  const work = meta.storageWork ??= {}
  if (Object.hasOwn(work, name)) throw new Error(`Duplicate storage measurement "${name}"`)
  work[name] = { ...counts }
}
