import type { Component } from 'vue';
import type { PackFERegistration, SurfaceDefinition } from '../fe/index.ts';
import type { NativePackDeclaration } from '../framework/pack-catalog.ts';
import type { SurfaceDeclaration } from '../framework/surface-declaration.ts';

/** Declare an authored frontend fixture before admitting its runtime stand-ins; never calls its code. */
export function nativeFrontendDeclarationFixture(fixture: PackFERegistration): NativePackDeclaration {
  const component = 'fixtures/frontend.ts#Component';
  const settings = (name: string, form: Component | undefined, parts: Readonly<Record<string, Component>> | undefined) => ({
    schema: { type: 'object' },
    defaults: {},
    ...(form !== undefined && { form: `fixtures/${name}.vue` }),
    ...(parts && { layout: Object.keys(parts).map((component) => ({ component })) }),
  });
  const groups = [...new Set([fixture.settingsForms, fixture.settingsParts].flatMap((byGroup) => Object.keys(byGroup ?? {})))];
  return {
    id: fixture.id,
    ...(groups.length && {
      settings: Object.fromEntries(groups.map((id) => [id, settings(id, fixture.settingsForms?.[id], fixture.settingsParts?.[id])])),
    }),
    features: Object.fromEntries(
      Object.entries(fixture.features ?? {}).map(([id, feature]) => {
        if (feature.default && !feature.surface) throw new Error(`Native feature fixture "${id}" claims a default without a surface`);
        const references = feature.references;
        return [
          id,
          {
            description: `Frontend fixture for ${id}.`,
            ...(feature.designation !== undefined && { designation: feature.designation }),
            ...((feature.settingsForm !== undefined || feature.settingsParts) && {
              settings: settings(id, feature.settingsForm, feature.settingsParts),
            }),
            ...(feature.surface && { surface: { ...surfaceDeclaration(feature.surface), ...(feature.default && { default: true }) } }),
            ...(references && {
              references: {
                types: Object.fromEntries(
                  Object.entries(references.types).map(([name, value]) => [
                    name,
                    { category: value.category, icon: 'Box', svgElements: value.svgElements },
                  ]),
                ),
                categories: Object.fromEntries(
                  Object.entries(references.categories).map(([name, value]) => [
                    name,
                    { label: value.label, icon: 'Box', useItems: 'fixtures/references.ts#useItems' },
                  ]),
                ),
              },
            }),
          },
        ];
      }),
    ),
    ...(fixture.artifacts && {
      artifacts: Object.fromEntries(
        fixture.artifacts.map((value) => [
          value.type,
          { icon: 'File', ...(value.fe?.component !== undefined && { fe: 'fixtures/artifact.vue' }) },
        ]),
      ),
    }),
    ...(fixture.blocks && {
      blocks: Object.fromEntries(
        fixture.blocks.map((value) => [
          value.type,
          { ...(value.kind !== undefined && { kind: value.kind }), ...(value.fe !== undefined && { fe: 'fixtures/block.vue' }) },
        ]),
      ),
    }),
    ...(fixture.appExtensions && {
      appExtensions: Object.fromEntries(Object.keys(fixture.appExtensions).map((id) => [id, 'fixtures/extension.vue'])),
    }),
    ...(fixture.textEditor && {
      textEditor: Object.fromEntries(
        Object.entries(fixture.textEditor).map(([id, value]) => [
          id,
          {
            ...(value.extensions && { extensions: Object.fromEntries(Object.keys(value.extensions).map((name) => [name, component])) }),
            ...(value.popups && { popups: Object.fromEntries(Object.keys(value.popups).map((name) => [name, 'fixtures/popup.vue'])) }),
            ...(value.isSuggestionActive !== undefined && { isSuggestionActive: 'fixtures/editor.ts#isSuggestionActive' }),
          },
        ]),
      ),
    }),
  };
}

function surfaceDeclaration(surface: SurfaceDefinition): SurfaceDeclaration {
  return {
    label: surface.label,
    state: 'fixtures/frontend.ts#State',
    ...(surface.chrome !== undefined && { chrome: 'fixtures/frontend.ts#chrome' }),
    ...(surface.icon !== undefined && { icon: 'Box' }),
    ...(surface.canvas !== undefined && { canvas: 'fixtures/canvas.vue' }),
    ...(surface.panel !== undefined && { panel: 'fixtures/panel.vue' }),
    ...(surface.chat !== undefined && { chat: 'fixtures/chat.vue' }),
    ...(surface.isPinned !== undefined && { isPinned: surface.isPinned }),
    ...(surface.hotkeys !== undefined && { hotkeys: surface.hotkeys }),
    ...(surface.options !== undefined && { options: surface.options }),
    ...(surface.fallbackPanel !== undefined && {
      fallbackPanel: { label: surface.fallbackPanel.label, toggle: surface.fallbackPanel.toggle, isShown: 'fixtures/frontend.ts#isShown' },
    }),
  };
}
