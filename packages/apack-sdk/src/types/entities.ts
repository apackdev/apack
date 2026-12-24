/*───────────────────────────────────────────────────────────────────────────
 * The SDK's EARS namespace: the engine's (@elmdb/ears) types and attribute
 * names. Which entity types, relation kinds and roles there are is each
 * pack's, in its data door (`#generated/ears`).
 *
 * CHANGE CONTROL: these types are a specified contract, and editor completions and error messages
 * depend on their exact form. Don't change them to make one call site compile; fix the call site.
 * Read packages/apack-sdk/TYPED-EARS.md (the contract and the pre-change checklist) first.
 *───────────────────────────────────────────────────────────────────────────*/
import { EARS as Core } from '@elmdb/ears';

export const EARS = {
  AttrKindValues: Core.AttrKindValues,
  AttrKind: Core.AttrKind,
} as const;

export namespace EARS {
  // ─── Entity ────────────────────────────────────────────────────────────
  export type Entity = Core.Entity;
  export type EntityId<E extends string = string> = Core.EntityId<E>;
  export type RelationId = Core.RelationId;

  // ─── RelKind ───────────────────────────────────────────────────────────
  export type RelKind = Core.RelKind;

  // ─── RoleKind ──────────────────────────────────────────────────────────
  export type RoleKind = Core.RoleKind;

  export type AttrKind = Core.AttrKind;

  export type AttributePayloads = Core.AttributePayloads;
  export type AttributeValue<K extends AttrKind = AttrKind> = Core.AttributeValue<K>;
  export type AttributeTypeMap = Core.AttributeTypeMap;
  export type AttributeType = Core.AttributeType;
  export type AttributeStore = Core.AttributeStore;
}
