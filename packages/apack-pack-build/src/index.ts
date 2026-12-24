// Reads a pack's source, and compiles what no bundler does: its content, its help and the modules generated for it.

// The pack
export { listPack, readPackText, type PackListing } from './pack/listing.ts';
export { typedDoors } from './pack/doors.ts';
export { describeImportedPack, describePackSource, type DescribedPack, type LanguageSource, type PackDescription } from './pack/read.ts';
export type { SourcePlace } from './pack/scripts.ts';

// Its machines, held to what one may do and to each other
export { validatePackGraphs, type MachineSource } from './validate-graphs.ts';
export { packValidation, type PackDiagnostic, type PackValidation, type SkippedPackCheck } from './diagnostics.ts';

// What it ships as content
export { compileContent, type CompileContentOptions, type ContentToCompile, type PackContent } from './content-compiler.ts';
export { compileBuiltinFormat } from './content/format.ts';
