import { hostSuite } from '../../scripts/lib/host-suite.ts';
import viteConfig from './vite.config.ts';

export default hostSuite(import.meta.filename, {
  // As it is built, so no pack's source is among the modules
  ...viteConfig({ command: 'build', mode: 'test' }),
  test: {
    environment: 'jsdom',
    // TypeScript's 9 MB are in it, which Node reads as they are
    server: { deps: { external: [/\/monaco-editor\//] } },
  },
});
