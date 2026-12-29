// What a terminal's bell may show as a system notification: text of a bounded length, and nothing else. The notification
// is the main process's, so the test reads what was shown rather than whether a call was made.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const environment = vi.hoisted(() => ({ isTour: false }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => environment }));

import { notifications, resetElectronStub } from './electron-stub.ts';
import {
  MAX_NOTIFICATION_BODY,
  MAX_NOTIFICATION_TAG,
  MAX_NOTIFICATION_TITLE,
  TAG_MEMORY_MS,
  createNotifier,
  notificationProblem,
  showNotification,
} from '../src/modules/notify-access.ts';

beforeEach(() => resetElectronStub());

describe('what a bell may show as a system notification', () => {
  it('shows a title and body that are text, and says it did', () => {
    expect(showNotification('Terminal', 'Rang the bell')).toBe(true);
    expect(notifications.shown).toEqual([{ title: 'Terminal', body: 'Rang the bell' }]);
  });

  it('refuses a title that is not text, and shows nothing', () => {
    for (const title of [undefined, null, 42, { text: 'x' }, ['x']]) {
      expect(showNotification(title, 'body'), String(title)).toBe(false);
    }
    expect(notifications.shown).toEqual([]);
  });

  it('refuses a body that is not text, and shows nothing', () => {
    expect(showNotification('Terminal', 42)).toBe(false);
    expect(notifications.shown).toEqual([]);
  });

  it('refuses a title longer than the most one holds, rather than cutting it', () => {
    const long = 'x'.repeat(MAX_NOTIFICATION_TITLE + 1);
    expect(notificationProblem(long, 'body')).toMatch(/title is longer than/);
    expect(showNotification(long, 'body')).toBe(false);
    expect(notifications.shown).toEqual([]);
  });

  it('refuses a body longer than the most one holds, rather than cutting it', () => {
    expect(showNotification('Terminal', 'x'.repeat(MAX_NOTIFICATION_BODY + 1))).toBe(false);
    expect(notifications.shown).toEqual([]);
  });

  it('shows a title of exactly the most it holds', () => {
    const full = 'x'.repeat(MAX_NOTIFICATION_TITLE);
    expect(showNotification(full, '')).toBe(true);
    expect(notifications.shown).toEqual([{ title: full, body: '' }]);
  });

  it('says in the log why the system refused one', () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    showNotification('Terminal', 'Rang the bell');
    notifications.left[0]!.emit('failed', {}, 'Not allowed for this app');
    expect(warned.mock.calls).toEqual([['[notify] The system showed no notification:', 'Not allowed for this app']]);
    warned.mockRestore();
  });

  it('shows nothing where the system cannot show a notification, or in a run whose windows stay hidden', () => {
    notifications.supported = false;
    expect(showNotification('Terminal', 'Rang the bell')).toBe(false);
    notifications.supported = true;
    vi.stubEnv('PLAYWRIGHT_TEST', 'true');
    expect(showNotification('Terminal', 'Rang the bell')).toBe(false);
    expect(notifications.shown).toEqual([]);
    vi.unstubAllEnvs();
  });

  it('shows nothing of the made-up work somebody is shown around in', () => {
    environment.isTour = true;
    expect(showNotification('Terminal', 'Rang the bell')).toBe(false);
    environment.isTour = false;
    expect(notifications.shown).toEqual([]);
  });

  it('refuses a tag that is not text, or longer than the title may be', () => {
    expect(notificationProblem('Terminal', 'body', 42)).toMatch(/tag is not text/);
    expect(notificationProblem('Terminal', 'body', 'x'.repeat(MAX_NOTIFICATION_TAG + 1))).toMatch(/tag is longer than/);
    expect(notificationProblem('Terminal', 'body', undefined)).toBeUndefined();
    expect(notificationProblem('Terminal', 'body', 'bell:1')).toBeUndefined();
  });

  describe('one notification for one bell, however many windows heard it', () => {
    // Every unfocused window asks for the same bell with the bell's id as its tag; the notifier is the one place they meet.
    let at = 0;
    let notify: ReturnType<typeof createNotifier>;
    const askAt = (time: number, title: unknown, body: unknown, tag?: unknown): boolean => {
      at = time;
      return notify(title, body, tag);
    };
    beforeEach(() => {
      at = 0;
      notify = createNotifier(() => at);
    });

    it('shows the same tag asked from two windows as one notification', () => {
      expect(askAt(0, 'Terminal', 'Rang the bell', 't-1#1')).toBe(true);
      expect(askAt(400, 'Terminal', 'Rang the bell', 't-1#1')).toBe(false);
      expect(notifications.shown).toEqual([{ title: 'Terminal', body: 'Rang the bell' }]);
    });

    it('shows two different tags with the same title and body, both', () => {
      expect(askAt(0, 'Terminal', 'Rang the bell', 't-1#1')).toBe(true);
      expect(askAt(400, 'Terminal', 'Rang the bell', 't-1#2')).toBe(true);
      expect(notifications.shown).toEqual([
        { title: 'Terminal', body: 'Rang the bell' },
        { title: 'Terminal', body: 'Rang the bell' },
      ]);
    });

    it('shows an ask with no tag every time', () => {
      expect(askAt(0, 'Terminal', 'Rang the bell')).toBe(true);
      expect(askAt(0, 'Terminal', 'Rang the bell')).toBe(true);
      expect(notifications.shown).toHaveLength(2);
    });

    it('shows a tag again once it is older than TAG_MEMORY_MS, and not before', () => {
      expect(askAt(0, 'Terminal', 'Rang the bell', 't-1#1')).toBe(true);
      expect(askAt(TAG_MEMORY_MS - 1, 'Terminal', 'Rang the bell', 't-1#1')).toBe(false);
      expect(askAt(TAG_MEMORY_MS, 'Terminal', 'Rang the bell', 't-1#1')).toBe(true);
      expect(notifications.shown).toHaveLength(2);
    });
  });
});
