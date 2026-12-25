import type { Session } from 'electron';

/** Something a page asks Chromium for, by the name Electron puts it to the app under */
export type Permission = Parameters<NonNullable<Parameters<Session['setPermissionCheckHandler']>[0]>>[1];

/**
 * Lets a session's pages have `allowed` and nothing else, without the user being asked. Both handlers are needed: a page
 * asks through a request, and Chromium answers some calls from the check alone, which Electron allows when no check
 * handler is set.
 */
export function limitPermissions(
  session: Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler'>,
  allowed: ReadonlySet<Permission>,
): void {
  session.setPermissionRequestHandler((_contents, permission, answer) => answer(allowed.has(permission)));
  session.setPermissionCheckHandler((_contents, permission) => allowed.has(permission));
}
