// `apack pack build`: which build its flags ask for.
import { ensureCheckoutPackages } from '../build/checkout-packages.ts';
import { findPackRoot } from '../utils.ts';

export async function buildCommand(args: string[]): Promise<void> {
  const root = findPackRoot(process.cwd());
  const asked = (flag: string) => args.includes(flag);
  const [mode, ...others] = ['--codegen', '--dev', '--release', '--watch'].filter(asked);
  if (others.length > 0) throw new Error(`${mode} can't be combined with ${others.join(', ')}`);
  if (asked('--frontend') && mode !== '--dev') throw new Error('--frontend goes with --dev: any other build has the frontend');
  if (mode === '--watch') {
    const { watchPackBuild } = await import('../build/watch.ts');
    // `npm run dev` forks this and boots the app on the build it writes, so it waits to be told of the first one. A
    // watcher whose session is over, however it ended, builds for nobody
    process.once('disconnect', () => process.kill(process.pid, 'SIGTERM'));
    await watchPackBuild(root, { onFirstBuild: () => process.send?.({ type: 'ready' }) });
    return;
  }
  // What a checkout links is compiled against as it was last built, so that comes first
  await ensureCheckoutPackages(root);
  const force = asked('--force');
  if (mode === '--codegen') {
    const { runCodegen } = await import('../build/codegen.ts');
    const written = await runCodegen(root, { force });
    console.log(written > 0 ? `src/__generated__/: ${written} files` : 'src/__generated__/ is up to date');
    return;
  }
  // Set before the build's modules load: some are published as a development and a production half and choose by this
  // as they do, the Vue compiler among them. A pack's output is the same whatever started its build.
  process.env.NODE_ENV = 'production';
  const { buildPack } = await import('../build/build-pack.ts');
  await buildPack(root, { dev: mode === '--dev', frontend: asked('--frontend'), release: mode === '--release', force });
  // It ran modules of the pack, and one may have left something open that would keep this process
  process.exit();
}
