// The lint rule `apack/button-has-name`: a button in a Vue template says what it does to someone who can't see its icon.
//
// A screen reader reads a button's text, and with none, its `aria-label`, `aria-labelledby` or `title`. A button
// holding only an icon component has none of them and is read as "button". `vuejs-accessibility` checks links and form
// controls for this and not buttons.
import type { Rule } from 'eslint';

/** The parts of `vue-eslint-parser`'s template nodes this reads */
interface TemplateNode {
  type: string;
  value?: string;
  rawName?: string;
  startTag?: { attributes: TemplateAttribute[] };
  children?: TemplateNode[];
}
interface TemplateAttribute {
  directive: boolean;
  key: { name: string | { name: string }; argument?: { name?: string } | null };
  value?: { value?: string } | null;
}

/** The attribute an entry sets, plain or bound: `aria-label` for both `aria-label="x"` and `:aria-label="x"` */
function attributeName({ directive, key }: TemplateAttribute): string | undefined {
  if (!directive) return key.name as string;
  const directiveName = (key.name as { name: string }).name;
  if (directiveName === 'bind') return key.argument?.name ?? '*';
  return directiveName === 'text' || directiveName === 'html' ? `v-${directiveName}` : undefined;
}

/** `*` is `v-bind="attributes"`, which may set any of them */
const NAMES = new Set(['aria-label', 'aria-labelledby', 'title', 'v-text', 'v-html', '*']);

const sets = (node: TemplateNode, names: ReadonlySet<string>): boolean =>
  (node.startTag?.attributes ?? []).some(
    (attribute) => names.has(attributeName(attribute) ?? '') && (attribute.directive || attribute.value?.value?.trim() !== ''),
  );

const hidden = (node: TemplateNode): boolean =>
  (node.startTag?.attributes ?? []).some(
    (attribute) => !attribute.directive && attribute.key.name === 'aria-hidden' && attribute.value?.value !== 'false',
  );

/** What gives an element its words where they aren't inside it: an image's own, and the text the kit marks words in */
const WORDS: Record<string, ReadonlySet<string>> = { img: new Set(['alt']), Highlight: new Set(['text']) };

/** Whether anything inside is read out: text, an interpolation, a slot the caller fills, or an element with a name or words */
const saysSomething = (node: TemplateNode): boolean =>
  (node.children ?? []).some((child) => {
    if (child.type === 'VText') return child.value!.trim() !== '';
    if (child.type === 'VExpressionContainer') return true;
    if (child.rawName === 'slot') return true;
    if (hidden(child)) return false;
    const words = WORDS[child.rawName ?? ''];
    return sets(child, NAMES) || (words !== undefined && sets(child, words)) || saysSomething(child);
  });

/** The components that draw a `<button>` of their own, unless `as-child` has them take the one inside */
const BUTTON_COMPONENTS = new Set([
  'Button',
  'DialogTrigger',
  'DialogClose',
  'PopoverTrigger',
  'DropdownMenuTrigger',
  'ComboboxTrigger',
  'TooltipTrigger',
]);
const AS_CHILD = new Set(['as-child', 'asChild']);

const isButton = (node: TemplateNode): boolean =>
  node.rawName === 'button'
  || (BUTTON_COMPONENTS.has(node.rawName ?? '')
    && !(node.startTag?.attributes ?? []).some((attribute) => AS_CHILD.has(attributeName(attribute) ?? '')))
  || (node.startTag?.attributes ?? []).some(
    (attribute) => !attribute.directive && attribute.key.name === 'role' && attribute.value?.value === 'button',
  );

export const buttonHasName: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: { description: 'a button has text, an aria-label or a title' },
    messages: {
      unnamed: 'A screen reader reads this button as "button" and no more: give it text, or an `aria-label` saying what pressing it does.',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices as {
      defineTemplateBodyVisitor?: (visitor: Record<string, (node: TemplateNode) => void>) => Rule.RuleListener;
    };
    return (
      services.defineTemplateBodyVisitor?.({
        VElement(node) {
          if (isButton(node) && !sets(node, NAMES) && !hidden(node) && !saysSomething(node))
            context.report({ node: node as never, messageId: 'unnamed' });
        },
      }) ?? {}
    );
  },
};
