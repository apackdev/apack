import vue from 'unplugin-vue/vite';
import type { Plugin } from 'vite';
import { hostSuite } from '../../scripts/lib/host-suite.ts';

// What the package is built with. Its types are those of a newer Vite, which it brings along
const compiler = vue() as unknown as Plugin;

export default hostSuite(import.meta.filename, { plugins: [compiler] });
