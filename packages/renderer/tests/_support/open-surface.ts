// A surface drawn as the shell draws it: its machine is started and told so, and its canvas is on the page.
import { createApp, nextTick, type Component } from 'vue';
import { system, type AnyEvent, type Asks, type Shape, type State } from '@apackdev/state';
import type { SurfaceDefinition } from '@apackdev/sdk/fe';
import type { FeatureRef } from '@apackdev/sdk/define';

/** The window's system, which the spec binds (`startFeTestRuntime({ stateSystem })`) before it opens a surface in it */
export const windowSystem = () => system({ side: 'window' });

export async function openSurface(sys: ReturnType<typeof windowSystem>, ref: FeatureRef, surface: SurfaceDefinition) {
  sys.start(ref, surface.state as State<Shape, AnyEvent, Asks>);
  const send = (event: object) => sys.send({ ref }, event as never);
  send({ type: 'SURFACE_STARTED', ownsAppLayout: true });
  const root = document.body.appendChild(document.createElement('div'));
  const app = createApp(surface.canvas as Component);
  app.mount(root);
  await nextTick();
  return {
    root,
    /** What the shell sends the surface: back, a crumb pressed */
    send,
    /** What the header says, with what each crumb leads to */
    trail: () =>
      (surface.chrome as { breadcrumb: (of: unknown) => { label: string; target: string; info?: object }[] }).breadcrumb(sys.read({ ref })),
    close() {
      app.unmount();
      root.remove();
      sys.stop({ ref } as never);
    },
  };
}
