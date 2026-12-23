// The app's own page: which surfaces the toolbar has a button for, and what is asked before the windows forget their layout
import { afterEach, expect, it } from 'vitest';
import { HOST } from '@apackdev/host/fe';
import { byRole, fakePrompts, settle } from '@apackdev/sdk/testing/fe';
import { openSettingsWindow, settingsOf, type SettingsWindow } from './settings-window.ts';

let settingsWindow: SettingsWindow;
afterEach(() => settingsWindow.close());

it('shows and hides every surface, those with no settings of their own too, but for the settings themselves', async () => {
  settingsWindow = await openSettingsWindow({ settings: settingsOf() });
  await settingsWindow.draw();
  const developer = byRole('checkbox', 'Developer') as HTMLInputElement;
  expect(developer.checked, 'hidden until somebody asks for it').toBe(false);
  expect(developer.closest('li')!.textContent).toContain("Look through the app's data and its logs.");
  developer.click();
  expect(settingsWindow.askedOfShell).toEqual([{ type: 'SET_SURFACE_VISIBILITY', surface: HOST.developer, visible: true }]);
  const settings = byRole('checkbox', 'Settings') as HTMLInputElement;
  expect([settings.checked, settings.disabled], 'the way back').toEqual([true, true]);
});

it.each([true, false])('forgets what the windows remember of their layout when the person answers %s', async (agreed) => {
  const prompts = fakePrompts({ confirm: agreed });
  settingsWindow = await openSettingsWindow({ settings: settingsOf(), prompts });
  await settingsWindow.draw();
  localStorage.setItem('kept', 'yes');
  byRole('button', 'Clear cache…').click();
  await settle();
  expect(prompts.confirmations).toMatchObject([{ action: 'Clear', danger: true }]);
  expect(localStorage.getItem('kept')).toBe(agreed ? null : 'yes');
  expect(prompts.notices).toMatchObject(agreed ? [{ kind: 'success', title: 'App cache cleared' }] : []);
  localStorage.clear();
});
