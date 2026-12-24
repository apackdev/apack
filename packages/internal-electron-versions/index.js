// What the installed Electron carries: its Node, which the main process is built for, and its Chrome, which the bridge is.
// Asked of the program, so that a new Electron needs no version changed by hand.
import { execFileSync } from 'node:child_process';
import electron from 'electron';

/** Asks the installed program itself. `npx electron` reads the manifest of every workspace before it starts the same */
function getElectronEnv() {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  return JSON.parse(execFileSync(electron, ['-p', 'JSON.stringify(process.versions)'], { encoding: 'utf-8', env }));
}

function createElectronEnvLoader() {
  let inMemoryCache = null;

  return () => {
    if (inMemoryCache) {
      return inMemoryCache;
    }

    return (inMemoryCache = getElectronEnv());
  };
}

const envLoader = createElectronEnvLoader();

export function getElectronVersions() {
  return envLoader();
}

export function getChromeVersion() {
  return getElectronVersions().chrome;
}

export function getChromeMajorVersion() {
  return getMajorVersion(getChromeVersion());
}

export function getNodeVersion() {
  return getElectronVersions().node;
}

export function getNodeMajorVersion() {
  return getMajorVersion(getNodeVersion());
}

function getMajorVersion(version) {
  return parseInt(version.split('.')[0]);
}
