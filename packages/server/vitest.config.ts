import { hostSuite } from '../../scripts/lib/host-suite.ts';

// `describe`, `it` and `expect` are there without an import
export default hostSuite(import.meta.filename, { test: { globals: true } });
