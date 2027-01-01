// What Codex asks before it goes on: to do what the sandbox keeps from it, and what its model wants to know.
import type { AskedRequest, WantedByServer } from '../../provider.ts';
import type { RequestAnswer } from '../../types.ts';
import type { Asker } from './app-server.ts';
import { commandIn } from './command-line.ts';
import type { CodexQuestion, CodexRequest, ToolApproval } from './protocol.ts';

const CHOICES = [
  { id: 'accept', label: 'Allow', allows: true },
  { id: 'acceptForSession', label: 'Allow for session', allows: true },
  { id: 'decline', label: 'Deny', allows: false },
];

/** What each of them is for the tool of a server, which is asked about in words of its own */
const FOR_TOOLS: Readonly<Record<string, object>> = {
  accept: { action: 'accept', content: {} },
  acceptForSession: { action: 'accept', content: {}, _meta: { persist: 'session' } },
  decline: { action: 'decline' },
};

/** Whether it is a question with none in it */
export const asksNothing = ({ method, params }: CodexRequest): boolean =>
  method === 'item/tool/requestUserInput' && params.questions.length === 0;

/** What a server itself wants of its user, fields to fill in or a link to open: the chat has nothing to ask that with yet */
export const wantedByServer = ({ method, params }: CodexRequest): WantedByServer | undefined =>
  method === 'mcpServer/elicitation/request' && !approvalIn(params._meta)
    ? { server: params.serverName, message: params.message }
    : undefined;

const approvalIn = (meta: object | null | undefined): ToolApproval | undefined =>
  meta && 'codex_approval_kind' in meta && meta.codex_approval_kind === 'mcp_tool_call' ? (meta as ToolApproval) : undefined;

/**
 * What the user is asked. What Codex's own reviewer may decide, it is asked and not they, so what comes here is theirs to answer.
 * `itemOf` says in which item of the chat a tool of a server is used, by the tool's name. What an agent uses is in none
 */
export function requestFor(
  { method, params }: CodexRequest,
  { agent, files }: Asker,
  itemOf?: (tool: string) => string | undefined,
): AskedRequest {
  const who = agent ? (agent.name ? `${agent.name}, an agent Codex started,` : 'An agent Codex started') : 'Codex';
  if (method === 'item/tool/requestUserInput') return questionsFor(params.questions, who);
  if (method === 'mcpServer/elicitation/request') {
    const { tool_name: name, tool_params: input = {} } = approvalIn(params._meta)!;
    const tool = `${params.serverName}/${name}`;
    const toolUse = agent ? undefined : itemOf?.(tool);
    return {
      kind: 'permission',
      title: `${who} wants to use a tool of ${params.serverName}`,
      about: name,
      tool,
      ...(toolUse && { toolUse }),
      input,
      choices: CHOICES,
    };
  }
  const reason = params.reason ? { reason: params.reason } : {};
  if (method === 'item/fileChange/requestApproval') {
    const more = params.grantRoot ? { andAnythingUnder: params.grantRoot } : {};
    return {
      kind: 'permission',
      title: `${who} wants to change files`,
      about: files.join(', ') || 'File changes',
      tool: 'file_change',
      toolUse: params.itemId,
      input: { files, ...more },
      choices: CHOICES,
      ...reason,
    };
  }
  const { command, cwd, networkApprovalContext: network } = params;
  return {
    kind: 'permission',
    title: network ? `${who} wants to connect to ${network.host}` : `${who} wants to run a command`,
    about: network?.host || (command && commandIn(command)) || 'A command',
    tool: 'command',
    toolUse: params.itemId,
    input: { ...(command && { command }), ...(cwd && { cwd }) },
    choices: CHOICES,
    ...reason,
  };
}

/** The user's answer, as Codex takes it */
export function resultOf(request: CodexRequest, answer: RequestAnswer): object {
  if (answer.kind === 'permission') {
    return request.method === 'mcpServer/elicitation/request' ? FOR_TOOLS[answer.choice] : { decision: answer.choice };
  }
  const questions = request.method === 'item/tool/requestUserInput' ? request.params.questions : [];
  return { answers: Object.fromEntries(questions.map((question) => [question.id, { answers: answersTo(question, answer) }])) };
}

/** Questions the chat can ask, or fields to fill in where an answer is not to be kept in it */
function questionsFor(questions: CodexQuestion[], who: string): AskedRequest {
  if (questions.some(({ isSecret }) => isSecret)) {
    return {
      kind: 'input',
      title: `${who} needs your input`,
      fields: questions.map(({ id, question, isSecret, options }) => ({
        id,
        label: question,
        secret: isSecret,
        ...(options?.length && { options: options.map(({ label }) => ({ id: label, label })) }),
      })),
    };
  }
  return {
    kind: 'question',
    questions: questions.map(({ id, question, header, options, isOther }) => ({
      id,
      question,
      header,
      options: (options ?? []).map(({ label, description }) => ({ id: label, label, ...(description && { description }) })),
      allowCustom: isOther || !options?.length,
    })),
  };
}

/** The answers to one question the way Codex's own client gives them: an option by its label, and words as a note */
function answersTo({ id, options }: CodexQuestion, answer: RequestAnswer): string[] {
  if (answer.kind === 'input') {
    const value = answer.values[id];
    if (!value) return [];
    return options?.some(({ label }) => label === value) ? [value] : [`user_note: ${value}`];
  }
  if (answer.kind !== 'question') return [];
  const { selected, words } = answer.answers[id] ?? { selected: [] };
  if (!words) return selected;
  return [...(selected.length === 0 && options?.length ? ['None of the above'] : selected), `user_note: ${words}`];
}
