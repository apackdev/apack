/**
 * What a request to leave plan mode says, narrowed to the fields the app shows.
 *
 * The input of `ExitPlanMode` is documented (`ExitPlanModeInput`, Agent SDK
 * reference) as `allowedPrompts`, the permissions a plan asks for, beside keys it
 * does not name. The plan is observed under two of those: `plan`, its text, and
 * `planFilePath`, the file the CLI saved it to.
 *
 * It takes `unknown` and never throws: a request is read inside the turn's stream,
 * which one of another shape must not end.
 *
 * Files without `export const meta` are auto-inlined into the consuming
 * action at compile time (see packages/default-setup/CLAUDE.md), so this
 * helper adds zero runtime dependencies.
 */

export interface AllowedPrompt {
  tool: 'Bash';
  prompt: string;
}

export interface ParsedPlanInput {
  /** Plan body as markdown. Empty string if missing. */
  plan: string;
  /** Path the CLI saved the plan to, if provided. */
  planFilePath?: string;
  /** Semantic bash permissions the plan expects to exercise. */
  allowedPrompts: AllowedPrompt[];
}

/**
 * Narrow an untyped ExitPlanMode tool input into a typed `ParsedPlanInput`.
 * Accepts `unknown` so callers can pass the raw `req.input` without any
 * upfront casting. Never throws.
 */
export function parseExitPlanModeInput(input: unknown): ParsedPlanInput {
  if (!input || typeof input !== 'object') {
    return { plan: '', allowedPrompts: [] };
  }
  const i = input as Record<string, unknown>;
  const plan = typeof i.plan === 'string' ? i.plan : '';
  const planFilePath = typeof i.planFilePath === 'string' ? i.planFilePath : undefined;
  const allowedPrompts = Array.isArray(i.allowedPrompts)
    ? (i.allowedPrompts as unknown[]).filter((p): p is AllowedPrompt => {
        if (!p || typeof p !== 'object') return false;
        const rec = p as { tool?: unknown; prompt?: unknown };
        return rec.tool === 'Bash' && typeof rec.prompt === 'string';
      })
    : [];
  return { plan, planFilePath, allowedPrompts };
}

/**
 * Build the plan body for the approval block's markdown content.
 * The MarkdownBlock component renders this inside a fixed-height
 * scrollable container (`max-h-80 overflow-y-auto`), so we pass the
 * full plan text — no truncation needed.
 *
 * Rules:
 *  - Strip leading/trailing whitespace.
 *  - Fall back to `(no plan content provided)` if empty after trim.
 *  - If allowedPrompts is non-empty, append a short "Requested permissions:"
 *    footer so the user knows what follow-up Bash access Claude wants.
 */
export function buildPlanApprovalContext(parsed: ParsedPlanInput): string {
  const trimmed = parsed.plan.trim();
  const footer =
    parsed.allowedPrompts.length > 0
      ? `\n\nRequested permissions:\n${parsed.allowedPrompts.map((p) => `• ${p.tool}: ${p.prompt}`).join('\n')}`
      : '';
  return (trimmed || '(no plan content provided)') + footer;
}
