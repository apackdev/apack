// What Claude Code asks before it uses a tool. It is started so that it asks for every one it is not allowed from the
// start (`turn.ts`): what the session's settings allow is answered here, and the rest is the user's to answer.
import type { BlockQuestion } from '#features/threads/be/types.ts';
import type { AskedRequest } from '../../provider.ts';
import type { RequestAnswer } from '../../types.ts';
import type { PermissionResult } from './protocol.ts';
import { asksTheUser, isEdit, summaryOf } from './tools.ts';

/** Whether the settings already allow a tool. `planning`, it may write the plan down, which the CLI has it do in a file */
export function isAllowed(tool: string, input: Record<string, unknown>, permissionMode: unknown, planning: boolean): boolean {
  if (asksTheUser(tool)) return false;
  if (permissionMode === 'bypassPermissions') return true;
  if (planning) return tool === 'Write' && isPlanFile(input.file_path);
  return permissionMode === 'acceptEdits' && isEdit(tool);
}

const isPlanFile = (file: unknown) => typeof file === 'string' && /(^|[\\/])\.claude[\\/]plans[\\/].+\.md$/i.test(file);

/** What the user is asked for a tool; nothing where it asks a question that has none in it */
export function requestFor(tool: string, input: Record<string, unknown>, permissionMode: unknown): AskedRequest | undefined {
  if (tool === 'ExitPlanMode') {
    return { kind: 'plan', plan: planIn(input), ...(permissionMode === 'default' && { settings: { permissionMode: 'acceptEdits' } }) };
  }
  if (tool === 'AskUserQuestion') {
    const questions = questionsIn(input);
    return questions.length > 0 ? { kind: 'question', questions } : undefined;
  }
  return {
    kind: 'permission',
    title: `Claude Code wants to use ${tool}`,
    about: summaryOf(input) || tool,
    tool,
    input,
    choices: [
      { id: 'allow', label: 'Allow', allows: true },
      ...(isEdit(tool) ? [{ id: 'allow-edits', label: 'Allow all edits', allows: true, settings: { permissionMode: 'acceptEdits' } }] : []),
      { id: 'deny', label: 'Deny', allows: false },
    ],
  };
}

/** The user's answer, as the CLI takes it */
export function resultOf(answer: RequestAnswer, input: Record<string, unknown>): PermissionResult {
  if (answer.kind === 'plan' && answer.decision !== 'approve') {
    return { behavior: 'deny', message: `The user wants the plan changed:\n${answer.words || 'They did not say how'}` };
  }
  if (answer.kind !== 'question') return { behavior: 'allow', updatedInput: input };
  const answers = Object.entries(answer.answers).map(([question, { selected, words }]) => [
    question,
    [...selected, ...(words ? [words] : [])].join(', '),
  ]);
  return { behavior: 'allow', updatedInput: { ...input, answers: Object.fromEntries(answers) } };
}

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
