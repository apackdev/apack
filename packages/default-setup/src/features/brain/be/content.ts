// The actions and prompts of `src/content`, by the name that its flows call them by
import type { Services } from '../../../replaced/services.ts';
import * as claudeCodeAnswerQuestion from '../../../content/actions/claude-code/answer-question.ts';
import * as claudeCodeApprovePlanClearContext from '../../../content/actions/claude-code/approve-plan-clear-context.ts';
import * as claudeCodeApproveTool from '../../../content/actions/claude-code/approve-tool.ts';
import * as claudeCodeCcCommand from '../../../content/actions/claude-code/cc-command.ts';
import * as claudeCodeCcCompact from '../../../content/actions/claude-code/cc-compact.ts';
import * as claudeCodeCcContext from '../../../content/actions/claude-code/cc-context.ts';
import * as claudeCodeCcDirOps from '../../../content/actions/claude-code/cc-dir-ops.ts';
import * as claudeCodeCcFork from '../../../content/actions/claude-code/cc-fork.ts';
import * as claudeCodeCcGoal from '../../../content/actions/claude-code/cc-goal.ts';
import * as claudeCodeCcRecap from '../../../content/actions/claude-code/cc-recap.ts';
import * as claudeCodeCcSessionOps from '../../../content/actions/claude-code/cc-session-ops.ts';
import * as claudeCodeChat from '../../../content/actions/claude-code/chat.ts';
import * as claudeCodeDenyTool from '../../../content/actions/claude-code/deny-tool.ts';
import * as claudeCodeHandleDirectorySelect from '../../../content/actions/claude-code/handle-directory-select.ts';
import * as claudeCodeHandleFork from '../../../content/actions/claude-code/handle-fork.ts';
import * as claudeCodeHandleRevert from '../../../content/actions/claude-code/handle-revert.ts';
import * as claudeCodeHandleRewind from '../../../content/actions/claude-code/handle-rewind.ts';
import * as claudeCodeHandleSummarize from '../../../content/actions/claude-code/handle-summarize.ts';
import * as claudeCodePauseTurn from '../../../content/actions/claude-code/pause-turn.ts';
import * as claudeCodeReconcileState from '../../../content/actions/claude-code/reconcile-state.ts';
import * as claudeCodeRouteResponse from '../../../content/actions/claude-code/route-response.ts';
import * as claudeCodeStreamPaused from '../../../content/actions/claude-code/stream-paused.ts';
import * as claudeCodeStreamStarted from '../../../content/actions/claude-code/stream-started.ts';
import * as claudeCodeTurnCompleted from '../../../content/actions/claude-code/turn-completed.ts';
import * as claudeCodeUnqueueMessage from '../../../content/actions/claude-code/unqueue-message.ts';
import * as claudeCodeUpdatePermissionMode from '../../../content/actions/claude-code/update-permission-mode.ts';
import * as claudeCodeUpdateWorktree from '../../../content/actions/claude-code/update-worktree.ts';
import * as codexAnswerQuestions from '../../../content/actions/codex/answer-questions.ts';
import * as codexApproveTool from '../../../content/actions/codex/approve-tool.ts';
import * as codexCdxCommand from '../../../content/actions/codex/cdx-command.ts';
import * as codexCdxCompact from '../../../content/actions/codex/cdx-compact.ts';
import * as codexCdxFork from '../../../content/actions/codex/cdx-fork.ts';
import * as codexCdxSessionOps from '../../../content/actions/codex/cdx-session-ops.ts';
import * as codexChat from '../../../content/actions/codex/chat.ts';
import * as codexDenyTool from '../../../content/actions/codex/deny-tool.ts';
import * as codexGoalContinue from '../../../content/actions/codex/goal-continue.ts';
import * as codexHandleDirectorySelect from '../../../content/actions/codex/handle-directory-select.ts';
import * as codexHandleFork from '../../../content/actions/codex/handle-fork.ts';
import * as codexHandleRevert from '../../../content/actions/codex/handle-revert.ts';
import * as codexHandleRewindUnsupported from '../../../content/actions/codex/handle-rewind-unsupported.ts';
import * as codexHandleSummarize from '../../../content/actions/codex/handle-summarize.ts';
import * as codexPauseTurn from '../../../content/actions/codex/pause-turn.ts';
import * as codexReconcileState from '../../../content/actions/codex/reconcile-state.ts';
import * as codexRefinePlan from '../../../content/actions/codex/refine-plan.ts';
import * as codexRouteResponse from '../../../content/actions/codex/route-response.ts';
import * as codexStartServer from '../../../content/actions/codex/start-server.ts';
import * as codexStreamPaused from '../../../content/actions/codex/stream-paused.ts';
import * as codexTurnCompleted from '../../../content/actions/codex/turn-completed.ts';
import * as codexUnqueueMessage from '../../../content/actions/codex/unqueue-message.ts';
import * as codexUpdateSessionSettings from '../../../content/actions/codex/update-session-settings.ts';
import * as instructions from '../../../content/actions/commands/instructions.ts';
import * as pr2md from '../../../content/actions/commands/pr2md.ts';
import * as takeBackTurn from '../../../content/actions/git/take-back-turn.ts';
import * as checkOnboarding from '../../../content/actions/onboarding/check-onboarding.ts';
import * as handleOnboardingResponse from '../../../content/actions/onboarding/handle-onboarding-response.ts';
import * as ignoreOnboardingMessage from '../../../content/actions/onboarding/ignore-onboarding-message.ts';
import * as initOnboarding from '../../../content/actions/onboarding/init-onboarding.ts';
import * as handleCcImportThreadsStep from '../../../content/actions/onboarding/steps/handle-cc-import-threads-step.ts';
import * as handleChooseModeStep from '../../../content/actions/onboarding/steps/handle-choose-mode-step.ts';
import * as handlePickThreadStep from '../../../content/actions/onboarding/steps/handle-pick-thread-step.ts';
import * as handleProjectsStep from '../../../content/actions/onboarding/steps/handle-projects-step.ts';
import * as handleWelcomeStep from '../../../content/actions/onboarding/steps/handle-welcome-step.ts';
import * as editTips from '../../../content/prompts/edit-phase-tips-system.ts';
import * as planTips from '../../../content/prompts/plan-phase-tips-system.ts';
import * as recap from '../../../content/prompts/recap-system.ts';

type Run = (params: Record<string, unknown>, services: Services) => unknown;

const actions = [
  claudeCodeAnswerQuestion,
  claudeCodeApprovePlanClearContext,
  claudeCodeApproveTool,
  claudeCodeCcCommand,
  claudeCodeCcCompact,
  claudeCodeCcContext,
  claudeCodeCcDirOps,
  claudeCodeCcFork,
  claudeCodeCcGoal,
  claudeCodeCcRecap,
  claudeCodeCcSessionOps,
  claudeCodeChat,
  claudeCodeDenyTool,
  claudeCodeHandleDirectorySelect,
  claudeCodeHandleFork,
  claudeCodeHandleRevert,
  claudeCodeHandleRewind,
  claudeCodeHandleSummarize,
  claudeCodePauseTurn,
  claudeCodeReconcileState,
  claudeCodeRouteResponse,
  claudeCodeStreamPaused,
  claudeCodeStreamStarted,
  claudeCodeTurnCompleted,
  claudeCodeUnqueueMessage,
  claudeCodeUpdatePermissionMode,
  claudeCodeUpdateWorktree,
  codexAnswerQuestions,
  codexApproveTool,
  codexCdxCommand,
  codexCdxCompact,
  codexCdxFork,
  codexCdxSessionOps,
  codexChat,
  codexDenyTool,
  codexGoalContinue,
  codexHandleDirectorySelect,
  codexHandleFork,
  codexHandleRevert,
  codexHandleRewindUnsupported,
  codexHandleSummarize,
  codexPauseTurn,
  codexReconcileState,
  codexRefinePlan,
  codexRouteResponse,
  codexStartServer,
  codexStreamPaused,
  codexTurnCompleted,
  codexUnqueueMessage,
  codexUpdateSessionSettings,
  instructions,
  pr2md,
  takeBackTurn,
  checkOnboarding,
  handleOnboardingResponse,
  ignoreOnboardingMessage,
  initOnboarding,
  handleCcImportThreadsStep,
  handleChooseModeStep,
  handlePickThreadStep,
  handleProjectsStep,
  handleWelcomeStep,
];

export const ACTIONS: Map<string, Run> = new Map(actions.map(({ meta, action }) => [meta.label, action as Run]));
export const PROMPTS: ReadonlyMap<string, () => string> = new Map(
  [editTips, planTips, recap].map(({ meta, template }) => [meta.label, template]),
);
