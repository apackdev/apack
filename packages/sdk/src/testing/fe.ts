// Frontend-only test helpers: zero Node modules, zero EARS database, zero inference/`ai`.
export { startFeTestRuntime, stopFeTestRuntime, type FeTestRuntimeOptions } from './fe-runtime.ts';
export { fakeDrafts } from './fake-drafts.ts';
export { fakeSettings, type FakeSettings, type FakeSettingsReset, type FakeSettingsUpdate } from './fake-settings.ts';
export { fakePrompts, type FakePrompts } from './prompts.ts';
export { population } from './population.ts';
export { byRole, mount, mountHeld, press, settle, unmountAll } from './page.ts';
