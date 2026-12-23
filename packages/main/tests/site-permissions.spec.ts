import { beforeEach, describe, expect, it } from 'vitest';
import type { Session } from 'electron';
import { resetElectronStub, session } from './electron-stub.ts';
import { limitSitePermissions } from '../src/modules/browser/site-permissions.ts';

const sites = () => session.fromPartition('persist:browser');
beforeEach(() => {
  resetElectronStub();
  limitSitePermissions(sites() as unknown as Session);
});

describe('what a site in the in-app browser may do unasked', () => {
  it.each(['clipboard-read', 'media', 'geolocation', 'some-permission-added-later'])('refuses %s', (permission) => {
    expect(sites().permits(permission)).toEqual({ asked: false, checked: false });
  });

  it.each(['clipboard-sanitized-write', 'notifications'])('allows %s', (permission) => {
    expect(sites().permits(permission)).toEqual({ asked: true, checked: true });
  });
});
