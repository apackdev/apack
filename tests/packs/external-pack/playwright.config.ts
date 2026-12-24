import { definePackE2EConfig } from '@apackdev/tools/testing/playwright';

// Everything a pack's E2E suite needs: `tests/e2e`, the suite's timeout, one worker per three cores — each
// launches its own app on its own data dir — and output under `.apack/tests/`. Pass anything Playwright takes.
export default definePackE2EConfig({ use: { trace: 'retain-on-failure' } });
