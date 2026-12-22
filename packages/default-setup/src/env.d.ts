/// <reference types="vite/client" />

// Pack FE code imports single-file components. The pack's `typecheck` is vue-tsc, which reads each one's own
// types; to a plain TypeScript, which cannot read .vue files, one is a component whose props it does not know.
declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default component;
}
