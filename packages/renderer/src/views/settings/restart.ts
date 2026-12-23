/** Closes the app and opens it again. Its windows can't do that: the app blocks a navigation that a page starts, a reload too */
export async function restartApp(): Promise<void> {
  const relaunch = window.electronAPI?.apiStatus.relaunch;
  if (!relaunch) throw new Error('Close apack and open it again to finish.');
  await relaunch();
}
