import { useState } from '#generated/fe.ts';

/** Opens another folder in Code: the one a person chooses, or one that is known already */
export function useOpenFolder() {
  const { state: code, child } = useState('code');
  const { send } = useState(() => child('explorer'));

  const openFolder = (path: string) => send({ type: 'explorer.SET_BASE_DIRECTORY', path });

  async function chooseFolder(): Promise<void> {
    const path = await window.electronAPI?.fileUtils.selectDirectory();
    if (path && path !== code.value.data.baseDirectory) openFolder(path);
  }

  return { openFolder, chooseFolder };
}
