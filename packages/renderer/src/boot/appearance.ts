import type { SettingsPort } from '@apackdev/sdk/fe';
import type { AppSettings } from '@apackdev/sdk/types';

type Appearance = AppSettings['appearance'];

const APPEARANCE_KEY = 'apack-appearance';

/**
 * Draws this window in the theme the app's `appearance` setting names, and follows the setting and the machine from there
 * on. The setting arrives only once the window has connected, after its first paint, so a window starts in the theme the
 * last one was told, which is kept beside the window's other data.
 */
export function startAppearance(settings: Pick<SettingsPort, 'get' | 'subscribe'>): () => void {
  const machinePrefersLight = window.matchMedia('(prefers-color-scheme: light)');
  const remembered = localStorage.getItem(APPEARANCE_KEY);
  let appearance: Appearance = remembered === 'light' || remembered === 'system' ? remembered : 'dark';

  const draw = () => {
    const light = appearance === 'light' || (appearance === 'system' && machinePrefersLight.matches);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
  };
  const follow = () => {
    const chosen = settings.get<AppSettings>({ kind: 'app' })?.appearance;
    if (chosen === undefined) return;
    appearance = chosen;
    localStorage.setItem(APPEARANCE_KEY, chosen);
    draw();
  };

  draw();
  follow();
  machinePrefersLight.addEventListener('change', draw);
  const stop = settings.subscribe(follow);
  return () => {
    stop();
    machinePrefersLight.removeEventListener('change', draw);
  };
}
