import { expect, type AppDriver } from '@apackdev/testing';
import type { Page } from '@playwright/test';

/** Turns a pack off, or on again, as its switch in Settings does */
export async function togglePack(app: AppDriver, packId: string): Promise<void> {
  const toggled = await app.ask('host/packs', { type: 'toggleEnabled', packId });
  if (!toggled.ok) throw new Error(toggled.failure.message);
}

/** The registration this window accepted for a pack's frontend, absent while none is loaded */
export const acceptedRuntime = (page: Page, packId: string): Promise<string | undefined> =>
  page.evaluate((packId) => (window as any).applicationState.read().data.acceptedPackRuntimes[packId], packId);

/**
 * Waits until the window accepts a frontend for the pack other than `previous`. Enabling a pack registers and
 * activates it and then reloads its frontend, so what that frontend renders (its surfaces, its settings form, its
 * steps) appears only once the shell has accepted the new runtime — seconds after the toggle on a hosted runner.
 */
export async function frontendAccepted(page: Page, packId: string, previous: string | undefined): Promise<void> {
  await expect
    .poll(
      async () => {
        const current = await acceptedRuntime(page, packId);
        return current !== undefined && current !== previous;
      },
      { message: `${packId} frontend accepted after reactivation` },
    )
    .toBe(true);
}

/**
 * Waits until the window has unloaded the pack's frontend. Disabling a pack tears it down in the API and then tells
 * each window, which unloads its frontend and with it what that frontend bound (its steps' implementations among them).
 */
export async function frontendUnloaded(page: Page, packId: string): Promise<void> {
  await expect
    .poll(async () => await acceptedRuntime(page, packId), { message: `${packId} frontend unloaded after disabling` })
    .toBeUndefined();
}
