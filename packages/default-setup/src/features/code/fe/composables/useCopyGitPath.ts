import { useState } from '#generated/state-fe.ts';

/** What the menu of a file git names copies: `path` is as git names it, from the top of the checkout */
export function useCopyGitPath() {
  const { state: code, child } = useState('code');
  const { send } = useState(() => child('explorer'));

  /** Where the file is on disk, which only the backend can say: the open folder may be one inside the checkout */
  const copyPath = (path: string) => send({ type: 'explorer.COPY_PATH', path, checkoutOf: code.value.data.baseDirectory });
  const copyRelativePath = (path: string) => window.electronAPI?.clipboard.writeText(path);

  return { copyPath, copyRelativePath };
}
