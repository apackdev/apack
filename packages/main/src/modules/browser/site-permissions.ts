import type { Session } from 'electron';
import { limitPermissions, type Permission } from '../../permissions.ts';

/**
 * What any site open in the in-app browser may do without the user being asked. Everything else is refused, and
 * reading the clipboard is refused on purpose: it holds whatever the user last copied anywhere, passwords included.
 */
const ALLOWED: ReadonlySet<Permission> = new Set<Permission>(['notifications', 'clipboard-sanitized-write']);

/** Holds a session's sites to `ALLOWED` */
export function limitSitePermissions(session: Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler'>): void {
  limitPermissions(session, ALLOWED);
}
