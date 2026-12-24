import * as fs from 'node:fs';
import * as path from 'node:path';
import { _appDirOf } from '@apackdev/sdk/utils';

const hostCompatibilityFile = (userDataDir: string) => path.join(_appDirOf(userDataDir), 'host.json');

/** What the apack that last started with a data dir can load, for tools that install packs into it without it running */
export interface HostCompatibility {
  /** Its version, which a pack's `hostVersion` range is checked against */
  version?: string;
  /**
   * The pack snapshot format it reads (`PACK_SNAPSHOT_FORMAT`), which a pack's build must be in for it to load.
   * Absent when an apack that doesn't record it last started with the data dir.
   */
  packFormat?: number;
}

/** Records what the apack starting with this data dir can load, so `apack pack install` and `apack pack dev` can check a pack against it. */
export function recordHostCompatibility(userDataDir: string, info: Required<HostCompatibility>): void {
  const current = readHostCompatibility(userDataDir);
  if (current.version === info.version && current.packFormat === info.packFormat) return;
  fs.mkdirSync(_appDirOf(userDataDir), { recursive: true });
  // Written aside and renamed, so a crash never leaves a truncated host.json
  const file = hostCompatibilityFile(userDataDir);
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify({ version: info.version, packFormat: info.packFormat }, null, 2) + '\n');
  fs.renameSync(temp, file);
}

/** What the apack that last started with this data dir recorded, each field absent when nothing says */
export function readHostCompatibility(userDataDir: string): HostCompatibility {
  let recorded: { version?: unknown; packFormat?: unknown };
  try {
    recorded = JSON.parse(fs.readFileSync(hostCompatibilityFile(userDataDir), 'utf-8')) ?? {};
  } catch {
    return {};
  }
  return {
    version: typeof recorded.version === 'string' ? recorded.version : undefined,
    packFormat: typeof recorded.packFormat === 'number' ? recorded.packFormat : undefined,
  };
}
