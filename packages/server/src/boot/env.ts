const IGNORED_ENV_FILE_ERRORS = new Set(['ENOENT', 'EISDIR', 'ENOTDIR', 'EACCES', 'EPERM']);

/** Adds what the working directory's `.env` says, when there is one, to the process's environment */
export function loadEnvFile(): void {
  try {
    process.loadEnvFile();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (!code || !IGNORED_ENV_FILE_ERRORS.has(code)) throw err;
  }
}
