import path from 'path';
import { fileURLToPath } from 'url';
import type { Config } from 'tailwindcss';
import containerQueries from '@tailwindcss/container-queries';
// By its path: Tailwind loads this file with a loader of its own, which would take the package's build by its name
import { uiTailwindPreset } from '../apack-ui/src/tailwind-preset';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packagesDir = path.join(__dirname, '..');

/**
 * A pack's components are in this window's CSS only while the dev server serves them from source, and the
 * dev server is what says so: `vite.config.ts`'s `devPackFrontendsPlugin` writes the directories into
 * `APACK_DEV_PACK_SOURCES`, and this reads them. **Nothing here infers an environment** — the variable is
 * absent in a built app rather than being deduced from one.
 *
 * A built app renders each pack's own bundle, whose `apack pack build` ran Tailwind over that pack's sources and
 * wrote `dist/runtime/fe.css`. Scanning them here as well would put a pack's classes in the app's
 * stylesheet twice, and — the reason it matters more than the duplication — it would make the app's build
 * read every pack's source, so `build:runtime` could no longer be cached on its own inputs.
 */
const devPackDirs = (process.env.APACK_DEV_PACK_SOURCES ?? '').split(path.delimiter).filter(Boolean);

export default {
  content: [
    path.join(__dirname, './index.html'),
    path.join(__dirname, './src/**/*.{vue,js,ts,jsx,tsx}'),
    path.join(packagesDir, 'apack-ui/src/**/*.{vue,js,ts,jsx,tsx}'),
    ...devPackDirs.map((dir) => path.join(dir, 'src/**/*.{vue,js,ts,jsx,tsx}')),
  ],
  // The app's theme: what `bg-surface`, `text-sm` or `z-dialog` mean. Every pack's own stylesheet is built with the same one
  presets: [uiTailwindPreset],
  plugins: [containerQueries],
} satisfies Config;
