import type { Component } from 'vue';
import { boundFeHost } from '../runtime/fe-host.ts';

/** The icon of a kind of step that a pack adds to flows, by `<pack>/<name>`. Nothing until the pack's frontend has loaded */
export const stepIcon = (type: string): Component | undefined => boundFeHost().packs.stepIcon(type);
