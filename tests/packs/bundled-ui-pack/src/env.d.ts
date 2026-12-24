// The pack's `typecheck` is vue-tsc, which reads what is in each component. To a plain TypeScript, which can't read .vue
// files, one is a component whose props it doesn't know.
declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default component;
}
