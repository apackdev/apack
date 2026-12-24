// The statuses and tags a thread may have are kept in Settings, and what a thread says of them is only their names.
import type { ArrayChanges } from '@apackdev/sdk/utils/pure';
import { query, write } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';

/**
 * Has every thread, archived or not, keep to a change of them: one that was renamed goes by its new name, and one that was
 * taken away is off the threads too. A thread is never without a status, so it has the first there is then
 */
export function followSettings({ statuses, tags }: ArrayChanges): void {
  if (!statuses && !tags) return;
  const [first] = settingsOf('threads').get().statuses;
  const statusNow = namesNow(statuses, 'label');
  const tagNow = namesNow(tags, 'name');
  for (const { id, status, tags: own = [] } of query('Thread').pick(['status', 'tags'])) {
    if (statusNow.has(status)) write(id).set('status', statusNow.get(status) ?? first.label);
    const left = own.flatMap((tag) => (tagNow.has(tag) ? (tagNow.get(tag) ?? []) : tag));
    if (own.some((tag) => tagNow.has(tag))) write(id).set('tags', left);
  }
}

/** What those are called now that are not called what they were, and `undefined` for those that are gone */
function namesNow(changed: ArrayChanges[string] | undefined, name: 'label' | 'name'): Map<string, string | undefined> {
  const names = new Map<string, string | undefined>(changed?.removed.map((gone) => [String(gone[name]), undefined]));
  for (const { from, to } of changed?.renames ?? []) names.set(from, to);
  return names;
}
