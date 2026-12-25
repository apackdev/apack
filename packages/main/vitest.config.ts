import * as path from 'node:path';
import { hostSuite } from '../../scripts/lib/host-suite.ts';

// The specs run on Node, where a stub records what the code under test asked Electron to do
const electron = path.join(import.meta.dirname, 'tests/electron-stub.ts');

export default hostSuite(import.meta.filename, { resolve: { alias: { electron } } });
