import { beforeEach, describe, expect, it } from 'vitest';
import type { Session } from 'electron';
import { limitSitePermissions } from '../src/modules/browser/site-permissions.ts';

type Limited = Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler'>;
type RequestHandler = NonNullable<Parameters<Limited['setPermissionRequestHandler']>[0]>;
type CheckHandler = NonNullable<Parameters<Limited['setPermissionCheckHandler']>[0]>;

let onRequest: RequestHandler;
let onCheck: CheckHandler;
beforeEach(() => {
  limitSitePermissions({
    setPermissionRequestHandler: (handler) => {
      onRequest = handler!;
    },
    setPermissionCheckHandler: (handler) => {
      onCheck = handler!;
    },
  });
});

/** What a site is told when it asks, and what Chromium is told when it looks without asking */
function answers(permission: string): { asked: boolean; checked: boolean } {
  let asked: boolean | undefined;
  onRequest(
    {} as never,
    permission as never,
    (granted) => {
      asked = granted;
    },
    {} as never,
  );
  return { asked: asked!, checked: onCheck(null, permission as never, 'https://example.com', {} as never) };
}

describe('what a site in the in-app browser may do unasked', () => {
  it.each(['clipboard-read', 'media', 'geolocation', 'some-permission-added-later'])('refuses %s', (permission) => {
    expect(answers(permission)).toEqual({ asked: false, checked: false });
  });

  it.each(['clipboard-sanitized-write', 'notifications'])('allows %s', (permission) => {
    expect(answers(permission)).toEqual({ asked: true, checked: true });
  });
});
