// Loading a pack's frontend: which URL its files are at, what is made of what they export, and what unloading takes back.
// The two things only a window can do, importing a module and adding a stylesheet, arrive as `PackFrontendIO`, so the rules
// hold wherever this runs and the browser's part stays the renderer's.
import { frontendRegistrationOf, type PackFrontend, type Surface } from '@apackdev/sdk/fe';
import type { LoadedPackEntry } from '../../../packs/layout-types.ts';
import type { FePackRegistry } from '../../../fe/pack-store.ts';
import type { ShellPackFrontends } from '../../../fe/pack-frontends.ts';

/** One attempt owns its prepared stylesheet; another attempt cannot dispose it. */
export interface PackFrontendStyle {
  ready: Promise<void>;
  /** Applies loaded styles; the previous accepted owner remains until its own disposal. */
  commit(): void;
  dispose(): void;
}

export interface PackFrontendStyles {
  /** Fetch without applying; readiness and cancellation belong to this lease. */
  prepare(packId: string, href: string): PackFrontendStyle;
  /** Explicit pack unload disposes accepted and pending styles. */
  remove(packId: string): void;
}

type FrontendModule = Promise<{ default?: unknown }>;

/**
 * A pack's frontend served from its source on this disk, by pack id. A dev server fills it (the renderer's
 * `virtual:dev-pack-frontends`); a built app's is empty.
 *
 * It is preferred over `pack://` when the pack is in it, because its modules are in the dev server's own
 * graph: that is what lets a `.vue` edit patch the component rather than reload the whole page. It is keyed
 * by pack id and asks nothing else about the pack — a pack is in it because its source is here.
 */
export type DevPackFrontends = Record<string, () => FrontendModule>;

/** What loading a pack's frontend needs from the window it loads into */
export interface PackFrontendIO {
  /** Imports a module by URL, as the window's dynamic `import()` does */
  importModule(url: string): FrontendModule;
  styles: PackFrontendStyles;
  /** The packs this window serves from source, preferred over `pack://`; none in a built app */
  devFrontends?: DevPackFrontends;
}

/** The shell's pack frontends over one window (`ShellPackFrontends`) */
export function createPackFrontends(io: PackFrontendIO, packs: FePackRegistry): ShellPackFrontends {
  const attempts = new Map<string, object>();
  const appliedStyles = new Map<string, PackFrontendStyle>();

  /** Has the pack's styles be `style`, or none */
  function applyStyle(packId: string, style: PackFrontendStyle | undefined): void {
    style?.commit();
    appliedStyles.get(packId)?.dispose();
    if (style) appliedStyles.set(packId, style);
    else appliedStyles.delete(packId);
  }

  async function importFrontend(url: string, load: () => FrontendModule): Promise<PackFrontend> {
    const module = await load().catch((error: unknown) => {
      // The URL names the pack, and the harness fails a pack that is under test on this line (`@apackdev/tools/testing`)
      console.error(`[pack-loader] Failed to load FE entry ${url}:`, error);
      throw error;
    });
    if (!module.default) throw new Error(`The default export of ${url} isn't a pack's frontend. Build the pack again.`);
    return module.default as PackFrontend;
  }

  return {
    async load(pack: LoadedPackEntry, signal?: AbortSignal): Promise<Surface[] | null> {
      const { id, manifest, buildRevision, registrationId, developmentBaseUrl, feEntry, feStyles } = pack;
      const attempt = {};
      attempts.set(id, attempt);
      const checkCurrent = () => {
        if (signal?.aborted || attempts.get(id) !== attempt) throw new Error(`Pack "${id}" frontend load was canceled`);
      };

      // The build is in the URL's folder, so that what the entry imports by a relative path is of the same one
      const baseUrl = developmentBaseUrl ?? `pack://${id}/builds/${buildRevision}`;
      const fromSource = io.devFrontends?.[id];
      if (!fromSource && !feEntry) {
        checkCurrent();
        applyStyle(id, undefined);
        packs.unregisterPackFE(id);
        return null;
      }
      const url = `${baseUrl}/${feEntry}`;
      const frontend = fromSource
        ? await importFrontend(`${baseUrl} (from source)`, fromSource)
        : await importFrontend(url, () => io.importModule(url));
      checkCurrent();
      const registration = frontendRegistrationOf(manifest, frontend);

      // Modules that a dev server serves bring their styles themselves
      const style = feStyles && !fromSource && !developmentBaseUrl ? io.styles.prepare(id, `${baseUrl}/${feStyles}`) : undefined;
      const drop = () => style?.dispose();
      signal?.addEventListener('abort', drop, { once: true });
      try {
        await style?.ready;
        checkCurrent();
      } catch (error) {
        drop();
        throw error;
      } finally {
        signal?.removeEventListener('abort', drop);
      }
      applyStyle(id, style);
      return packs.registerPackFE(registration, { build: buildRevision, registrationId });
    },

    unload(packId: string): void {
      attempts.delete(packId);
      appliedStyles.delete(packId);
      io.styles.remove(packId);
      packs.unregisterPackFE(packId);
    },
  };
}
