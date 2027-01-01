// What Claude Code asks before it uses a tool. It goes by the mode it is in, and by the user's own rules, so what it asks
// about is the user's to answer. In every mode there is something, if only to remove the home folder; and but in the one that
// asks for the least, to change what a shell or git runs by itself.
import type { BlockQuestion } from '#features/threads/be/types.ts';
import type { AskedRequest } from '../../provider.ts';
import type { PermissionChoice, RequestAnswer } from '../../types.ts';
import type { PermissionResult, PermissionUpdate, ToolRequest } from './protocol.ts';
import { grantsIn, offeredWith } from './rules.ts';
import { inPlain, isEdit, summaryOf } from './tools.ts';

/** The choice by which it needn't ask about the like again in this thread, and the one that is a no */
const FOR_SESSION = 'allow-session';
const DENY = 'deny';

/**
 * Why it asks for what it would do unasked in the mode that asks for the least: for the mode it is in, because it runs a command
 * (`other`, or `subcommandResults` for one of several parts), or because a file is outside its folders. In that mode too it asks
 * where a rule or a hook of the user's says so, and before what can't be made good again, and says so of one part of a command too
 */
const BY_MODE = ['mode', 'other', 'subcommandResults', 'workingDir'];

/** Whether it writes down the plan it makes, which it keeps in a file. That changes nothing of the user's */
export const writesPlan = ({ tool_name: tool, input: { file_path: file } }: ToolRequest): boolean =>
  tool === 'Write' && typeof file === 'string' && /(^|[\\/])\.claude[\\/]plans[\\/][^\\/]+\.md$/i.test(file);

/**
 * What the user is asked for a tool, in a session that is set to `permissionMode`: it may be `planning` before it goes by that,
 * or be kept from it. Nothing where it asks a question that has none in it
 */
export function requestFor(
  request: ToolRequest,
  { permissionMode, planning, isKept }: { permissionMode: unknown; planning: boolean; isKept: boolean },
): AskedRequest | undefined {
  const {
    tool_name: tool,
    tool_use_id: toolUse,
    input,
    decision_reason: reason,
    decision_reason_type: because,
    default_to_no: isNo = false,
    suppress_always_allow_rule: isOnce = false,
    requires_user_interaction: isForAPerson = false,
    agent_id: agent,
  } = request;
  if (tool === 'ExitPlanMode') {
    return { kind: 'plan', plan: planIn(input), ...(permissionMode === 'default' && { settings: { permissionMode: 'acceptEdits' } }) };
  }
  if (tool === 'AskUserQuestion') {
    const questions = questionsIn(input);
    return questions.length > 0 ? { kind: 'question', questions } : undefined;
  }
  // What it does not let be allowed for good can't be made good again
  const isGrave = isNo || isOnce;
  const bySettings = !planning && !isGrave && !isForAPerson && BY_MODE.includes(because ?? 'mode');
  const why = bySettings && isKept ? "Claude Code can't run with “Everything” here, so it asks" : reason && inPlain(reason);
  const offersEdits = isEdit(tool) && permissionMode === 'default' && !planning && (because ?? 'mode') === 'mode';
  const grants = grantsIn(offeredWith(request));
  const offersMore = grants.allowedTools.length + grants.addDirs.length > 0;
  const yes: PermissionChoice[] = [
    { id: 'allow', label: 'Allow', allows: true },
    ...(offersEdits ? [{ id: 'allow-edits', label: 'Allow all edits', allows: true, settings: { permissionMode: 'acceptEdits' } }] : []),
    ...(offersMore ? [{ id: FOR_SESSION, label: 'Allow for session', allows: true, grants }] : []),
  ];
  const no: PermissionChoice = { id: DENY, label: 'Deny', allows: false };
  return {
    kind: 'permission',
    title: `${agent ? 'An agent Claude Code started' : 'Claude Code'} wants to use ${tool}`,
    about: summaryOf(input) || tool,
    ...(why && { reason: why }),
    ...(bySettings && { bySettings }),
    tool,
    ...(toolUse && { toolUse }),
    input,
    choices: isGrave ? [no, ...yes] : [...yes, no],
  };
}

/** The user's answer to what it asked, as the CLI takes it. `mode` is the one it goes on in, where that is another than it is in */
export function resultOf(answer: RequestAnswer, request: ToolRequest, mode?: string): PermissionResult {
  if (answer.kind === 'plan' && answer.decision !== 'approve') {
    return { behavior: 'deny', message: `The user wants the plan changed:\n${answer.words || 'They did not say how'}` };
  }
  if (answer.kind === 'permission' && answer.choice === DENY) return { behavior: 'deny', message: 'The user does not allow this' };
  const { input } = request;
  const changes: PermissionUpdate[] = [
    ...(answer.kind === 'permission' && answer.choice === FOR_SESSION ? offeredWith(request) : []),
    ...(mode ? [{ type: 'setMode' as const, mode, destination: 'session' as const }] : []),
  ];
  return {
    behavior: 'allow',
    updatedInput: answer.kind === 'question' ? { ...input, answers: answersIn(answer) } : input,
    ...(changes.length > 0 && { updatedPermissions: changes }),
  };
}

const answersIn = ({ answers }: Extract<RequestAnswer, { kind: 'question' }>) =>
  Object.fromEntries(
    Object.entries(answers).map(([question, { selected, words }]) => [question, [...selected, ...(words ? [words] : [])].join(', ')]),
  );

/** The plan it hands over, with the commands it says it needs for it */
function planIn({ plan, allowedPrompts }: Record<string, unknown>): string {
  const commands = (Array.isArray(allowedPrompts) ? (allowedPrompts as Array<{ tool?: string; prompt?: string } | null>) : []).flatMap(
    (each) => (each?.prompt ? [`- ${each.tool ?? 'Bash'}: ${each.prompt}`] : []),
  );
  const text = typeof plan === 'string' ? plan.trim() : '';
  return `${text || '(The plan is empty)'}${commands.length > 0 ? `\n\nRequested permissions:\n\n${commands.join('\n')}` : ''}`;
}

/** The questions it asks. The CLI takes an answer by its question's text, and an option by its label */
function questionsIn({ questions }: Record<string, unknown>): BlockQuestion[] {
  if (!Array.isArray(questions)) return [];
  type Asked = {
    question?: string;
    header?: string;
    multiSelect?: boolean;
    options?: Array<{ label?: string; description?: string } | null>;
  };
  return (questions as Array<Asked | null>).flatMap((asked) => {
    if (!asked?.question) return [];
    const options = Array.isArray(asked.options) ? asked.options : [];
    return [
      {
        id: asked.question,
        question: asked.question,
        ...(asked.header && { header: asked.header }),
        options: options.flatMap((option) =>
          option?.label ? [{ id: option.label, label: option.label, ...(option.description && { description: option.description }) }] : [],
        ),
        multiSelect: asked.multiSelect === true,
        allowCustom: true,
      },
    ];
  });
}
