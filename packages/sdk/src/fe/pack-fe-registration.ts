import type { ReferenceBindings } from './reference-types.ts';
import type { Component } from 'vue';
import type { SurfaceDefinition } from './surface.ts';
import type { TextEditorExtensions } from './text-editor-extensions.ts';
import type { ArtifactDefinition } from '../artifacts/types.ts';
import type { BlockDefinition } from '../blocks/types.ts';

/**
 * A feature's frontend: its surface, the role it plays and whether it's the surface to open by default. A feature with
 * no surface is listed for its role alone, so the frontend resolves every role the backend does
 */
export interface PackFEFeature {
  surface?: SurfaceDefinition;
  references?: ReferenceBindings;
  /** Custom presentation for this feature's declared preferences, independent of its surface. */
  settingsForm?: Component;
  /** The components its settings page has parts from, by the path the page's `layout` names each by */
  settingsParts?: Readonly<Record<string, Component>>;
  /** What its settings page is listed with, where it has no surface whose icon that is */
  settingsIcon?: Component;
  /** The role the feature plays */
  designation?: string;
  /** This pack's surface to open when the app starts; only a feature with a surface claims it */
  default?: true;
}

/** What a pack's frontend registers with the app. `frontendRegistrationOf` makes it of the pack's manifest and its bundle */
export interface PackFERegistration {
  /** The pack this is the frontend of, as `PackRegistration.id` is for its backend */
  id: string;
  /** Feature id → its frontend, as `PackRegistration.features` is its backend. Each surface runs at `<packId>/<featureId>` */
  features?: Record<string, PackFEFeature>;
  /** Pack settings group id → its declared custom form. */
  settingsForms?: Record<string, Component>;
  /** Pack settings group id → the components its page has parts from, as a feature's `settingsParts` */
  settingsParts?: Record<string, Readonly<Record<string, Component>>>;
  /** The icon of each kind of step the pack adds to flows, by its name */
  steps?: Readonly<Record<string, Component>>;
  textEditor?: Record<string, TextEditorExtensions>;
  appExtensions?: Record<string, Component>;
  artifacts?: ArtifactDefinition[];
  blocks?: BlockDefinition[];
}
