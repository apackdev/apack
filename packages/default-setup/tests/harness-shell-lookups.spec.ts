// What the pack's backend reads of the registered packs stays there when the harness also binds a frontend host.
import { state } from '@apackdev/state';
import { expect, it } from 'vitest';
import { startShell } from '@apackdev/tools/testing/harness';
import { getDesignated, hasDesignation } from '@apackdev/sdk/designations';
import { getShippedFlows, getShippedScripts } from '@apackdev/sdk/framework';

it("keeps the backend's roles, scripts and flows while a shell is running", async () => {
  await startShell({ surfaces: { browser: { state: state<Record<string, never>, never>()({}) } } });

  expect(hasDesignation('flows')).toBe(true);
  expect(getDesignated('flows')).toBe('default-setup/flows');
  expect(getShippedScripts().map(({ id }) => id)).toContain('default-setup/recap');
  expect(getShippedFlows()).toBeInstanceOf(Array);
});
