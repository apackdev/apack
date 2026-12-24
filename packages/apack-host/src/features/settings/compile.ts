import { Ajv, type ErrorObject } from 'ajv';
import {
  _settingsJsonProblems,
  type PackManifest,
  type SettingsDefinition,
  type SettingsProblem,
  type SettingsValidator,
} from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';

const ajvOptions = {
  strict: true,
  allErrors: true,
  useDefaults: false,
  coerceTypes: false,
  removeAdditional: false,
  // A step of 0.1 has no exact binary form, so three of them are a multiple of it only this closely
  multipleOfPrecision: 9,
} as const;
/** What a setting's schema says to the settings page, and nothing to a validator, which would refuse a keyword it doesn't know */
const ANNOTATIONS = ['x-labels', 'x-unit', 'x-control', 'x-placeholder'];
// Checks schemas against Ajv's own meta-schema, and compiles none, so no pack's `$id` stays in it. Made when the first is
// checked: importing this module costs no Ajv.
let metaSchemaChecker: Ajv | undefined;

/** Defaults their own schema refuses, each problem with the path of the value */
export class SettingsDefaultsError extends Error {
  readonly problems: readonly SettingsProblem[];
  constructor(problems: readonly SettingsProblem[]) {
    super(`Invalid settings defaults: ${problems.map((problem) => `${problem.path.join('.') || 'root'}: ${problem.message}`).join('; ')}`);
    this.problems = problems;
  }
}

/**
 * What checks values against a settings definition, once its defaults have passed. Each definition gets an Ajv of its own,
 * so two packs may use the same schema `$id`.
 */
export function compileSettingsDefinition(definition: Pick<SettingsDefinition, 'schema' | 'defaults'>): SettingsValidator {
  const schema = structuredClone(definition.schema);
  const checker = (metaSchemaChecker ??= new Ajv(ajvOptions));
  if (!checker.validateSchema(schema)) throw new Error(`schema is invalid: ${checker.errorsText()}`);
  // Checked against the meta-schema above, which a new Ajv would compile once more to do the same
  const ajv = new Ajv({ ...ajvOptions, validateSchema: false }).addVocabulary(ANNOTATIONS);
  const validate = ajv.compile(schema);
  const validator: SettingsValidator = {
    validate(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return [{ path: [], keyword: 'type', message: 'Settings must be an object' }];
      }
      const problems = _settingsJsonProblems(value);
      if (problems.length) return problems;
      return validate(value) ? [] : (validate.errors ?? []).map(settingsProblem);
    },
  };
  const problems = validator.validate(definition.defaults);
  if (problems.length) {
    throw new SettingsDefaultsError(problems);
  }
  return validator;
}

function settingsProblem(error: ErrorObject): SettingsProblem {
  const path =
    error.instancePath === ''
      ? []
      : error.instancePath
          .slice(1)
          .split('/')
          .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  const property: unknown =
    error.keyword === 'required'
      ? error.params.missingProperty
      : error.keyword === 'additionalProperties'
        ? error.params.additionalProperty
        : undefined;
  if (typeof property === 'string') path.push(property);
  return { path, keyword: error.keyword, message: error.message ?? 'Invalid setting' };
}

/** What is wrong with the settings a pack declares, each at its place in the manifest. Nothing when all is well */
export function settingsDefinitionProblems({ settings = {}, features }: PackManifest): string[] {
  const definitions = [
    ...Object.entries(settings).map(([group, definition]) => [`settings.${group}`, definition] as const),
    ...Object.entries(features).flatMap(([id, feature]) =>
      feature.settings ? [[`features.${id}.settings`, feature.settings] as const] : [],
    ),
  ];
  return definitions.flatMap(([at, definition]) => {
    try {
      compileSettingsDefinition(definition);
      return [];
    } catch (error) {
      return error instanceof SettingsDefaultsError
        ? error.problems.map(({ path, message }) => `${[at, 'defaults', ...path].join('.')}: ${message}`)
        : [`${at}.schema: ${errorMessage(error)}`];
    }
  });
}
