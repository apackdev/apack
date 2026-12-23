// The lint rules `apack/theme-classes` and `apack/theme-colors`: a screen is written in the classes and the colours of the
// app's theme, and so is right in the dark and in the light one.
//
// Nothing else tells of a class nobody makes: a misspelled one, or the name of a colour that has gone, is found by whoever
// looks at the screen. One that brings a colour of its own, `bg-neutral-800` or `text-[#333]`, is right in one theme.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { Rule } from 'eslint';
import postcss, { type Declaration } from 'postcss';
import type { AST } from 'vue-eslint-parser';
import { uiTailwindPreset } from '../../packages/apack-ui/src/tailwind-preset.ts';

const require = createRequire(import.meta.url);
const resolveConfig = require('tailwindcss/resolveConfig.js') as (config: unknown) => unknown;
// How Tailwind's own formatter asks about a class: the package has no public way to
const { createContext } = require('tailwindcss/lib/lib/setupContextUtils.js') as { createContext(config: unknown): unknown };
const { generateRules } = require('tailwindcss/lib/lib/generateRules.js') as {
  generateRules(names: Set<string>, context: unknown): [unknown, { toString(): string }][];
};

const TOKENS_FILE = 'packages/apack-ui/src/tokens.css';
/** What says which classes and which colours there are: the imported preset, and the tokens it is made of */
export const THEME_FILES = ['packages/apack-ui/src/tailwind-preset.ts', TOKENS_FILE];

const readRepoFile = (file: string) => readFileSync(fileURLToPath(new URL(`../../${file}`, import.meta.url)), 'utf8');

/** What CSS a theme makes of a class, asked once for each: none of one it doesn't know */
function cssBy(theme: Record<string, unknown>): (name: string) => string {
  const context = createContext(resolveConfig({ ...uiTailwindPreset, content: [], theme }));
  const made = new Map<string, string>();
  return (name) => {
    const css =
      made.get(name)
      ?? generateRules(new Set([name]), context)
        .map(([, rule]) => String(rule))
        .join('\n');
    made.set(name, css);
    return css;
  };
}

const { extend, ...theme } = uiTailwindPreset.theme;
const { primary: _primary, neutral: _neutral, ...colors } = extend.colors;
const { height, ...scales } = { ...extend, colors };

/** The app's names in the place of Tailwind's: its colours, its text sizes, layers, durations and shadow */
const byTheApp = cssBy({ ...theme, ...scales, extend: { height } });

/** The same beside all of Tailwind's own, as the preset gives them while there are screens that write those */
const byTailwind = cssBy(uiTailwindPreset.theme);

/** The names of `tokens.css`: the colours there are */
const TOKENS = new Set(Array.from(readRepoFile(TOKENS_FILE).matchAll(/^\s*--([\w-]+):/gm), ([, name]) => name));

/** But `#0000`, which Tailwind writes for no shadow */
const OWN_COLOR =
  /#(?!0000\b)[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\((?!\s*var\()|\b(?:hwb|lab|lch|oklab|oklch)\(|(?<![\w-])(?:white|black|gr[ae]y|red|green|blue|yellow|orange|purple|pink)(?![\w-])/i;

/** Whether some CSS has a colour no token gives: one written out, or of a name there is no token of */
const hasOwnColor = (css: string): boolean =>
  OWN_COLOR.test(css) || Array.from(css.matchAll(/\brgba?\(\s*var\(--([\w-]+)\)/g)).some(([, name]) => !TOKENS.has(name));

/** The declarations with a colour of their own. A mask is cut out by opacity, so its black is none */
function ownColorsIn(css: string): Declaration[] {
  const found: Declaration[] = [];
  postcss.parse(css).walkDecls((declaration) => {
    if (!declaration.prop.includes('mask') && hasOwnColor(declaration.value)) found.push(declaration);
  });
  return found;
}

/** What is wrong with a class, by the message that says so */
function problemOf(name: string): 'unknown' | 'color' | 'scale' | 'dark' | undefined {
  // What the classes of other elements look for, which makes no CSS by itself
  if (/^(?:group|peer)(?:\/[\w-]+)?$/.test(name)) return undefined;
  if (/(?:^|:)dark:/.test(name)) return 'dark';
  if (byTheApp(name)) return ownColorsIn(byTheApp(name)).length > 0 ? 'color' : undefined;
  if (!byTailwind(name)) return 'unknown';
  // A shadow of Tailwind's is one of its sizes, though a colour is written in it
  return ownColorsIn(byTailwind(name)).some(({ prop }) => !/shadow(?:-colored)?$|^filter$/.test(prop)) ? 'color' : 'scale';
}

type Expression =
  | AST.ESLintExpression
  | { type: 'TSAsExpression' | 'TSSatisfiesExpression' | 'TSNonNullExpression'; expression: Expression };

/** A text with classes in it, and where in the file it begins */
interface ClassText {
  text: string;
  start: number;
}

const textOf = ({ value, range }: AST.ESLintLiteral): ClassText[] =>
  typeof value === 'string' ? [{ text: value, start: range[0] + 1 }] : [];

const blank = (part: string) => ' '.repeat(part.length);

/** The texts of a template, without a word an interpolation goes on with: `tiptap-${mode}` is no class yet */
const piecesOf = ({ quasis }: AST.ESLintTemplateLiteral): ClassText[] =>
  quasis.map(({ value, range }, index) => {
    let text = value.raw;
    if (index > 0) text = text.replace(/^\S+/, blank);
    if (index < quasis.length - 1) text = text.replace(/\S+$/, blank);
    return { text, start: range[0] + 1 };
  });

/**
 * The texts of the classes a bound `class` can come to. What a condition compares or a function is given is none. A
 * constant of the component is looked into, where the keys of an object only name its lists: `LOOKS[state].class` are
 * those it has as `class`, and `SIZES[size]` all it has.
 */
function classTextsIn(
  node: Expression | null | undefined,
  constants: ReadonlyMap<string, Expression>,
  constant?: { key?: string },
): ClassText[] {
  if (!node) return [];
  const into = (...parts: unknown[]) => parts.flatMap((part) => classTextsIn(part as Expression | null, constants, constant));
  const ofConstant = (part: unknown, key?: string) => {
    const { type, name } = part as AST.ESLintIdentifier;
    return type === 'Identifier' && !constant ? classTextsIn(constants.get(name), constants, { key }) : [];
  };
  switch (node.type) {
    case 'Literal':
      return textOf(node);
    case 'TemplateLiteral':
      return [...piecesOf(node), ...into(...node.expressions)];
    case 'ArrayExpression':
      return into(...node.elements);
    case 'ObjectExpression': {
      const properties = node.properties.filter((property) => property.type === 'Property');
      const isNamed = ({ key, computed }: AST.ESLintProperty) => !computed && key.type === 'Identifier' && key.name === constant?.key;
      if (constant) return into(...(properties.some(isNamed) ? properties.filter(isNamed) : properties).map(({ value }) => value));
      return properties.flatMap(({ key, computed }) =>
        key.type === 'Identifier' && !computed ? [{ text: key.name, start: key.range[0] }] : into(key),
      );
    }
    case 'ConditionalExpression':
      return into(node.consequent, node.alternate);
    case 'LogicalExpression':
      return node.operator === '&&' ? into(node.right) : into(node.left, node.right);
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
    case 'TSNonNullExpression':
      return into(node.expression);
    case 'MemberExpression': {
      let of: { type: string; object?: unknown } = node;
      while (of.type === 'MemberExpression') of = of.object as typeof of;
      return ofConstant(of, !node.computed && node.property.type === 'Identifier' ? node.property.name : undefined);
    }
    case 'CallExpression':
      return node.callee.type === 'Identifier' && node.callee.name === 'computed' ? into(node.arguments[0]) : ofConstant(node.callee);
    case 'ArrowFunctionExpression':
      if (node.body.type !== 'BlockStatement') return into(node.body);
      return into(...node.body.body.map((statement) => statement.type === 'ReturnStatement' && statement.argument));
    case 'Identifier':
      return ofConstant(node);
    default:
      return [];
  }
}

/** The constants of a component, by name, with what each is set to */
const constantsOf = (context: Rule.RuleContext): Map<string, Expression> =>
  new Map(
    (context.sourceCode.ast.body as unknown as AST.ESLintStatement[]).flatMap((statement) =>
      statement.type !== 'VariableDeclaration'
        ? []
        : statement.declarations.flatMap(({ id, init }) => (id.type === 'Identifier' && init ? [[id.name, init] as const] : [])),
    ),
  );

/** Whether a string of a script is a list of classes, which most of its words are, and not a sentence or the name of something else */
function isClassList({ text }: ClassText): boolean {
  if (!text.includes('-')) return false;
  const words = text.split(/\s+/).filter(Boolean);
  return words.filter((word) => /^[!@a-z[-]/.test(word) && byTailwind(word)).length * 2 > words.length;
}

interface Services {
  defineTemplateBodyVisitor?: (template: object, script?: object) => Rule.RuleListener;
  getDocumentFragment?: () => AST.VDocumentFragment | null;
}
const servicesOf = (context: Rule.RuleContext) => context.sourceCode.parserServices as Services;

type Attribute = AST.VAttribute | AST.VDirective;

/** The name of an attribute, plain or bound: `class` for both `class="a"` and `:class="b"` */
const nameOf = (attribute: Attribute): string => {
  if (!attribute.directive) return attribute.key.rawName;
  const { name, argument } = attribute.key;
  return name.name === 'bind' && argument?.type === 'VIdentifier' ? argument.rawName : '';
};

/** The CSS of a component's `<style>` blocks. One in another language is refused for that (`vue/block-lang`) */
const stylesOf = (context: Rule.RuleContext): { css: string; start: number }[] =>
  (servicesOf(context).getDocumentFragment?.()?.children ?? []).flatMap((block) =>
    block.type !== 'VElement' || block.name !== 'style' || block.startTag.attributes.some((attribute) => nameOf(attribute) === 'lang')
      ? []
      : block.children.flatMap((part) => (part.type === 'VText' ? [{ css: part.value, start: part.range[0] }] : [])),
  );

const classNamesIn = (css: string) => Array.from(css.matchAll(/\.((?:[\w-]|\\.)+)/g), ([, name]) => name.replaceAll('\\', ''));

/** Where in the file a piece of it is, for a report */
const placeIn = (context: Rule.RuleContext) => (start: number, text: string) => ({
  start: context.sourceCode.getLocFromIndex(start),
  end: context.sourceCode.getLocFromIndex(start + text.length),
});

export const themeClasses: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: { description: "a class is one the app's theme makes, in a colour that follows the theme" },
    messages: {
      unknown:
        "`{{name}}` makes no CSS: neither the app's theme (packages/apack-ui/src/tailwind-preset.ts) nor a stylesheet has such a class.",
      color:
        '`{{name}}` has a colour of its own, right in one theme at most. Take the token of what it is for: `bg-raised`, `text-fg-muted`, `border-line` (packages/apack-ui/src/tokens.css).',
      scale:
        "`{{name}}` is a size, a layer, a duration or a shadow of Tailwind's, where the app has a few of its own: `text-2xs` to `text-xl`, `z-panel` to `z-toast`, `duration-fast`, `shadow-popover` (packages/apack-ui/src/tailwind-preset.ts).",
      dark: '`{{name}}` is for one theme, where a token follows the theme by itself.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          stylesheets: {
            type: 'array',
            items: { type: 'string' },
            description: "The repo's CSS files whose classes a component may write",
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const { stylesheets = [] } = (context.options[0] ?? {}) as { stylesheets?: string[] };
    const known = new Set([...stylesheets.map(readRepoFile), ...stylesOf(context).map(({ css }) => css)].flatMap(classNamesIn));
    const constants = constantsOf(context);
    const place = placeIn(context);
    const reported = new Set<number>();

    function check(texts: ClassText[]) {
      for (const { text, start } of texts)
        for (const { 0: name, index } of text.matchAll(/\S+/g)) {
          const at = start + index;
          const messageId = known.has(name) || reported.has(at) ? undefined : problemOf(name);
          if (!messageId) continue;
          reported.add(at);
          context.report({ loc: place(at, name), messageId, data: { name } });
        }
    }

    // The lists a script keeps are read there as well, since another file may be the one that draws with them
    const script = {
      Literal: (node: AST.ESLintLiteral) => check(textOf(node).filter(isClassList)),
      TemplateLiteral: (node: AST.ESLintTemplateLiteral) => check(piecesOf(node).filter(isClassList)),
    };
    const template = {
      VAttribute(node: Attribute) {
        if (!node.value || !/(?:^|-)class$|Class$/.test(nameOf(node))) return;
        if (node.value.type === 'VLiteral') check([{ text: node.value.value, start: node.value.range[0] + 1 }]);
        else check(classTextsIn(node.value.expression as Expression | null, constants));
      },
    };
    return servicesOf(context).defineTemplateBodyVisitor?.(template, script) ?? (script as unknown as Rule.RuleListener);
  },
};

export const themeColors: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: { description: 'a colour in a `<style>` or a `style` is a token' },
    messages: {
      color:
        '`{{css}}` is right in one theme at most. Take a token: `rgb(var(--accent))`, `rgb(var(--fg) / 0.5)` (packages/apack-ui/src/tokens.css).',
    },
    schema: [],
  },
  create(context) {
    const place = placeIn(context);
    const report = (start: number, css: string) => context.report({ loc: place(start, css), messageId: 'color', data: { css } });
    const template = {
      VAttribute(node: Attribute) {
        if (!node.value || nameOf(node) !== 'style') return;
        const css = context.sourceCode.text.slice(...node.value.range);
        if (hasOwnColor(css)) report(node.value.range[0], css);
      },
    };
    return {
      ...servicesOf(context).defineTemplateBodyVisitor?.(template),
      Program() {
        for (const { css, start } of stylesOf(context))
          for (const declaration of ownColorsIn(css)) report(start + declaration.source!.start!.offset, declaration.toString());
      },
    };
  },
};
