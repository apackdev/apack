// The shell's surfaces: their order, moving between them, and surface history.
import { HOST_PACK_ID, splitRef } from '@apackdev/sdk/define';
import { surfaceNavigationItems } from '../../../fe/surface-navigation.ts';
import type { ShellContext, ShellOptions } from './types.ts';

/** Whether a surface is the app's own rather than a pack's */
export const isHostSurface = (id: string) => splitRef(id)?.packId === HOST_PACK_ID;

/** `surfaceIds` with the app's own (the host's: Settings) after every pack's, each group in its order */
export function withHostLast(surfaceIds: readonly string[]): string[] {
  return [...surfaceIds.filter((id) => !isHostSurface(id)), ...surfaceIds.filter(isHostSurface)];
}

/** Where a window is when nothing says which surface to show: at the first that has a tab, or, with none, at the first */
export function firstShown(
  { packs, catalog }: Pick<ShellOptions, 'packs' | 'catalog'>,
  surfaceIds: readonly string[],
  visibility: Readonly<Record<string, boolean>>,
): string | undefined {
  const items = surfaceNavigationItems(catalog, packs.surfaceBindings(), visibility);
  const tabs = new Set<string>(items.filter(({ visible }) => visible).map(({ id }) => id));
  return surfaceIds.find((id) => tabs.has(id)) ?? surfaceIds[0];
}

/** The adjacent declared tab, wrapping around; absent when the current tab is hidden. */
export function neighbourOf<T extends { id: string }>(
  visible: readonly T[],
  activeSurfaceId: string,
  direction: 'up' | 'down',
): T | undefined {
  const index = visible.findIndex((surface) => surface.id === activeSurfaceId);
  if (index === -1) return undefined;
  return visible[(index + (direction === 'up' ? -1 : 1) + visible.length) % visible.length];
}

/** The history after opening `surface`: moved within it when `historyIndex` is set (back and forward), else extended */
export function historyAfter(
  context: { readonly surfaceHistory: readonly string[]; readonly historyIndex: number },
  surface: string,
  historyIndex?: number,
): Pick<ShellContext, 'surfaceHistory' | 'historyIndex'> {
  if (historyIndex !== undefined) return { surfaceHistory: [...context.surfaceHistory], historyIndex };
  const history = context.surfaceHistory.slice(0, context.historyIndex + 1);
  if (history[history.length - 1] === surface) return { surfaceHistory: [...context.surfaceHistory], historyIndex: context.historyIndex };
  return { surfaceHistory: [...history, surface], historyIndex: history.length };
}
