/**
 * What an apply does about an item of a pack's content that the user has edited. Neither ever overwrites what they wrote:
 * the name says whose the item is from then on.
 *
 * `theirs`, the default, suits a starting point for the user's own writing: their first edit makes the item theirs,
 * never updated again. `offer` suits something of the pack's that the user has adapted, a template or a list of rules,
 * whose fixes they still want: they are told that there is a newer version, and decide.
 */
export const CONTENT_EDIT_POLICIES = ['theirs', 'offer'] as const;
export type ContentEditPolicy = (typeof CONTENT_EDIT_POLICIES)[number];
