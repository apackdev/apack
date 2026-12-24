import type { SpecialtyCompiler } from '../content-compiler.ts';
import { documentsCompiler, commandsCompiler } from './documents.ts';

/** Content keys the SDK compiles itself */
export const SPECIALTY_COMPILERS: Record<string, SpecialtyCompiler> = {
  documents: documentsCompiler as SpecialtyCompiler,
  commands: commandsCompiler as SpecialtyCompiler,
};
