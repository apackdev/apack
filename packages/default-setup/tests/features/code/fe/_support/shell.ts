/** The app's shell for a component that only reads it: the window is connected, and nothing else is so */
export const quietShell = (more: object = {}) => {
  const snapshot = {
    at: 'running.connected',
    data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, panelSizes: {}, ...more },
  };
  return { read: () => snapshot, subscribe: () => () => {}, send() {} } as never;
};
