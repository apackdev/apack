// What the app itself asks the agents and tells them. A user who changes one changes that (`features/agents/be/prompts.ts`).
import { definePrompt, optional, text } from '@apackdev/sdk/define';

const category = 'Agents';

export const commitMessage = definePrompt({
  id: 'commit-message',
  label: 'Commit message',
  description: 'Tells an agent how to write a commit message for you',
  category,
  params: {
    diff: text({ label: 'Changes', help: 'The output of git diff', multiline: true }),
    branch: optional(text()),
    repoName: optional(text({ label: 'Repository' })),
  },
  run({ params }) {
    const about = [params.repoName && `Repository: ${params.repoName}`, params.branch && `Branch: ${params.branch}`].filter(Boolean);
    return `Generate a git commit message for the following changes.

${about.length > 0 ? `${about.join('\n')}\n\n` : ''}Diff:

${params.diff}

Rules:
- Use conventional commits format: type(scope): description
- Types: feat, fix, refactor, docs, chore, style, test, perf, ci, build
- Scope is optional, use it when the change is clearly scoped to one area
- Keep the subject line under 72 characters
- Use imperative mood ("add" not "added", "fix" not "fixed")
- If the diff includes multiple logical changes, summarize the primary change on the subject line and add bullet points on subsequent lines
- Use the branch name as a hint for the change's purpose, but base the message on the actual diff
- Output ONLY the commit message — no preamble, no markdown, no backticks, no quotes, no explanation`;
  },
});

export const recap = definePrompt({
  id: 'recap',
  label: 'Recap of a conversation',
  description: 'Tells an agent how to summarize a conversation for you',
  category,
  run() {
    return `Recap the conversation provided in the user message. Include:
- What was discussed and decided
- Key actions taken (tool calls, file edits, commands run)
- Current status and any open items

Be concise — use bullet points and section headers. Don't editorialize.`;
  },
});

export const planAdvice = definePrompt({
  id: 'advice-planning',
  label: 'Advice while planning',
  description: 'Sent to Claude Code with every message while its mode is Plan. Leave it empty to send nothing',
  category,
  run() {
    return `If the user's message is unrelated to the planning task, handle it directly. Take the user's request literally before reinterpreting through prior context. Use the simplest tool for the job — don't launch agents when a single Read/Grep suffices.`;
  },
});

export const editAdvice = definePrompt({
  id: 'advice-editing',
  label: 'Advice while editing',
  description: 'Sent to Claude Code with every message while its mode is any but Plan. Leave it empty to send nothing',
  category,
  run() {
    return `Where there is a plan, implement only what it specifies. If something unexpected comes up, flag it instead of working around it.`;
  },
});
