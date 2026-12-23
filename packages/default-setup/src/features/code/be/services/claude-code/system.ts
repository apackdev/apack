import { run, type SubcommandOptions } from './subcommand.ts';

/** The CLI's version string (e.g. `claude 0.9.3 (macos, arm64)`). */
export async function version(opts?: SubcommandOptions): Promise<string> {
  return run(['--version'], opts);
}
