// Environment-agnostic utilities — safe to import from browser/renderer code.
// Node-dependent code lives in ./index.ts (the '@apackdev/sdk/utils' barrel).
// When adding a new pure utility, export it from here; if it needs fs/path/etc, export from index.ts only.
export * from './web-url.ts';
export * from './shared.ts';
export * from './compare-versions.ts';
export { randomId, type RandomIdOptions } from './random-id.ts';
export { _pathSegmentProblem } from './path-segment.ts';
export * from './change-detection.ts';
export { mergeText, keepSpelling } from './merge-text.ts';
export * from './shortcut.ts';
export { truncateResult, isTruncated, type TruncatedResult } from './truncate-result.ts';
export { redactSecrets, redactSecretText, REDACTED } from './redact.ts';

// Models and the companies behind them, by name
export {
  type ProviderName,
  type ModelId,
  type ModelKind,
  providerCapabilities,
  PROVIDER_BASE_URLS,
  type ModelIdOf,
  type EmbeddingModelId,
  type ImageModelId,
  type SpeechModelId,
  type TranscriptionModelId,
  type RerankingModelId,
  providerLabels,
  type ModelCatalogEntry,
  availableModels,
  parseModelId,
  isModelId,
} from '../services/models.ts';
// Times that come again
export { validateCronExpression } from './cron.ts';
// What was said, as one text
export { buildTranscript, type TranscriptMessage, type BuildTranscriptOptions } from '../actions/index.ts';
