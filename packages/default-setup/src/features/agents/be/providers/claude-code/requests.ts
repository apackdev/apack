// What Claude Code asks before it uses a tool. It goes by the mode it is in, and by the user's own rules, so what it asks
// about is the user's to answer. In every mode there are such things: to change what a shell or git runs by itself, say, or
// to remove the home folder.
import { stripVTControlCharacters } from 'node:util';
import type { BlockQuestion } from '#features/threads/be/types.ts';
import type { AskedRequest } from '../../provider.ts';
import type { PermissionChoice, RequestAnswer } from '../../types.ts';
import type { PermissionResult, ToolRequest } from './protocol.ts';
import { isEdit, summaryOf } from './tools.ts';

/** Whether it writes down the plan it makes, which it keeps in a file. That changes nothing of the user's */
export const writesPlan = (tool: string, { file_path: file }: Record<string, unknown>): boolean =>
  tool === 'Write' && typeof file === 'string' && /(^|[\\/])\.claude[\\/]plans[\\/][^\\/]+\.md$/i.test(file);

/**
 * What the user is asked for a tool, in a session that is set to `permissionMode`, and may be `planning` before it goes by
 * that. Nothing where it asks a question that has none in it
 */
export function requestFor(
  request: ToolRequest,
  { permissionMode, planning }: { permissionMode: unknown; planning: boolean },
): AskedRequest | undefined {
  const {
    tool_name: tool,
    input,
    decision_reason: reason,
    decision_reason_type: because,
    default_to_no: isGrave,
    agent_id: agent,
  } = request;
  if (tool === 'ExitPlanMode') {
    return { kind: 'plan', plan: planIn(input), ...(permissionMode === 'default' && { settings: { permissionMode: 'acceptEdits' } }) };
  }
  if (tool === 'AskUserQuestion') {
    const questions = questionsIn(input);
    return questions.length > 0 ? { kind: 'question', questions } : undefined;
  }
  const offersEdits = isEdit(tool) && permissionMode === 'default' && !planning && (because ?? 'mode') === 'mode';
  const yes: PermissionChoice[] = [
    { id: 'allow', label: 'Allow', allows: true },
    ...(offersEdits ? [{ id: 'allow-edits', label: 'Allow all edits', allows: true, settings: { permissionMode: 'acceptEdits' } }] : []),
  ];
  const no: PermissionChoice = { id: 'deny', label: 'Deny', allows: false };
  return {
    kind: 'permission',
    title: `${agent ? 'An agent Claude Code started' : 'Claude Code'} wants to use ${tool}`,
    about: summaryOf(input) || tool,
    ...(reason && { reason: stripVTControlCharacters(reason).trim() }),
    ...(because === 'mode' && !planning && { bySettings: true }),
    tool,
    input,
    choices: isGrave ? [no, ...yes] : [...yes, no],
  };
}

/** The user's answer, as the CLI takes it. `mode` is the one it goes on in, where that is another than it is in */
export function resultOf(answer: RequestAnswer, input: Record<string, unknown>, mode?: string): PermissionResult {
  if (answer.kind === 'plan' && answer.decision !== 'approve') {
    return { behavior: 'deny', message: `The user wants the plan changed:\n${answer.words || 'They did not say how'}` };
  }
  return {
    behavior: 'allow',
    updatedInput: answer.kind === 'question' ? { ...input, answers: answersIn(answer) } : input,
    ...(mode && { updatedPermissions: [{ type: 'setMode', mode, destination: 'session' }] }),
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
