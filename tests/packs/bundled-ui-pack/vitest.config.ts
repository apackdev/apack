import { definePackTestConfig } from '@apackdev/tools/testing/vitest';

export default definePackTestConfig({ dataDirPrefix: 'bundled-ui-fixture-', vue: true });
