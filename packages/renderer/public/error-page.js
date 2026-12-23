// The page a window shows once it has failed: `#error-page` in index.html, which this puts up, takes down and wires.
//
// It loads before the app and imports nothing, since what it has to say may be that the app's bundle never ran. It is
// a file, and its buttons are wired here, because the window runs no script written in the page
// (content-security-policy.ts).
(() => {
  const byId = (id) => document.getElementById(id);
  const page = byId('error-page');
  const subtitle = byId('error-subtitle');
  const stackTrace = byId('error-detail');
  const copyStack = byId('copy-stack-btn');
  const unexplained = subtitle.textContent;

  window.__showErrorPage = (title, detail) => {
    if (window.__errorPageShown) return;
    window.__errorPageShown = true;
    window.__errorPageTitle = title;

    byId('error-title').textContent = title || 'Something went wrong';
    subtitle.textContent = detail?.message || unexplained;
    const stack = (typeof detail === 'string' ? detail : detail?.stack) || '';
    stackTrace.textContent = stack;
    // Nothing to unfold where there is no stack
    stackTrace.closest('details').style.display = stack ? '' : 'none';

    page.style.display = 'flex';
    byId('app').style.display = 'none';
    // The window of a page that is still starting is hidden until its page says this, which an app that failed never does
    window.electronAPI?.rendererReady();
  };

  // For a failure that turned out not to be one. A page a later failure put up stays: only the one with this title goes
  window.__hideErrorPage = (title) => {
    if (!window.__errorPageShown || window.__errorPageTitle !== title) return;
    window.__errorPageShown = false;
    page.style.display = 'none';
    byId('app').style.display = '';
  };

  window.addEventListener('unhandledrejection', (event) => {
    // On the next turn: the app's own listeners are added after this one, and may say that a rejection is no failure
    setTimeout(() => {
      if (event.defaultPrevented) return;
      const { reason } = event;
      window.__showErrorPage('Something went wrong', reason instanceof Error ? reason.stack || reason.message : String(reason));
    }, 0);
  });

  subtitle.addEventListener('click', async () => {
    await navigator.clipboard.writeText(subtitle.textContent);
    subtitle.style.borderColor = 'rgb(var(--success-text, 74 222 128) / 0.6)';
    setTimeout(() => (subtitle.style.borderColor = ''), 1000);
  });
  copyStack.addEventListener('click', async (event) => {
    // The button is in the summary, which a click would fold
    event.preventDefault();
    await navigator.clipboard.writeText(stackTrace.textContent);
    copyStack.textContent = 'Copied!';
    setTimeout(() => (copyStack.textContent = 'Copy'), 1500);
  });
  byId('error-reload').addEventListener('click', () => {
    window.__errorPageShown = false;
    if (window.electronAPI) window.electronAPI.apiStatus.reload();
    else window.location.reload();
  });
  byId('error-restart').addEventListener('click', () => window.electronAPI?.apiStatus.relaunch());
  byId('error-logs').addEventListener('click', () => window.electronAPI?.apiStatus.openLogFile());
})();
