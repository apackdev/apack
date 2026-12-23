// The colours of code blocks: the classes highlight.js gives the parts of a language, which the app's stylesheet draws.
// The languages are a large part of what the rich text editor is made of, and most texts hold no code, so the first
// text with a code block in it loads them. Until they are there, code has one colour.
import type { createLowlight } from 'lowlight';
import type { Node } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Mapping, StepMap } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { createLogger } from '@apackdev/sdk/logger';

type Languages = ReturnType<typeof createLowlight>;
type Parsed = ReturnType<Languages['highlight']>['children'][number];

let languages: Languages | undefined;
let loading: Promise<Languages> | undefined;

/** After a failure the next call tries again */
function loadLanguages(): Promise<Languages> {
  loading ??= import('lowlight')
    .then(({ common, createLowlight }) => (languages = createLowlight(common)))
    .catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
  return loading;
}

/** A part of a block's text that has a colour of its own */
interface Part {
  from: number;
  to: number;
  classes: string;
}

/** What was read of each block, which is one object for as long as nothing in it changes */
const partsRead = new WeakMap<Node, readonly Part[]>();

/** The coloured parts of a block's text. What language it is in is guessed where it names none, or none that is known. */
function partsOf(block: Node, known: Languages): readonly Part[] {
  const before = partsRead.get(block);
  if (before) return before;
  const text = block.textContent;
  const language = block.attrs.language as string | null;
  const parts: Part[] = [];
  let at = 0;
  const read = (nodes: readonly Parsed[], classes: readonly string[]) => {
    for (const node of nodes) {
      if (node.type === 'element') read(node.children, [...classes, ...[node.properties.className].flat().map(String)]);
      else if (node.type === 'text') {
        const from = at;
        at += node.value.length;
        if (classes.length) parts.push({ from, to: at, classes: classes.join(' ') });
      }
    }
  };
  read((language && known.registered(language) ? known.highlight(language, text) : known.highlightAuto(text)).children, []);
  partsRead.set(block, parts);
  return parts;
}

interface Colors {
  doc: Node;
  shown: DecorationSet;
}

/**
 * The colours of a document. From the ones it had before, only a block that changed is read again and the rest move
 * along: a conversation is one document, and an answer being written changes it with every word.
 */
function colorsOf(doc: Node, blockType: string, known: Languages, before?: Colors): Colors {
  let [from, to, shown] = [0, doc.content.size, DecorationSet.empty];
  if (before) {
    const start = before.doc.content.findDiffStart(doc.content);
    if (start === null) return { doc, shown: before.shown };
    const end = before.doc.content.findDiffEnd(doc.content)!;
    // Beside something alike, what is the same from the start and what is from the end share a part
    const shared = Math.max(0, start - Math.min(end.a, end.b));
    [from, to] = [start, end.b + shared];
    shown = before.shown.map(new Mapping([new StepMap([from, end.a + shared - from, to - from])]), doc);
  }
  // One more on either side, for the block that lost its first or last part
  doc.nodesBetween(Math.max(0, from - 1), Math.min(doc.content.size, to + 1), (node, position) => {
    if (node.type.name !== blockType) return !node.isTextblock;
    const colored = partsOf(node, known).map(({ from, to, classes }) =>
      Decoration.inline(position + 1 + from, position + 1 + to, { class: classes }),
    );
    shown = shown.remove(shown.find(position, position + node.nodeSize)).add(doc, colored);
    return false;
  });
  return { doc, shown };
}

function hasBlock(doc: Node, blockType: string): boolean {
  let found = false;
  doc.descendants((node) => {
    found ||= node.type.name === blockType;
    return !found && !node.isTextblock;
  });
  return found;
}

/** Colours the blocks of the node type `blockType` names, in the one editor the plugin is made for */
export function codeHighlight(blockType: string): Plugin {
  let colors: Colors | undefined;
  return new Plugin({
    key: new PluginKey('codeHighlight'),
    props: {
      decorations({ doc }) {
        if (languages && colors?.doc !== doc) colors = colorsOf(doc, blockType, languages, colors);
        return colors?.shown;
      },
    },
    view(view) {
      let asked = false;
      async function loadForCode() {
        if (asked || languages || !hasBlock(view.state.doc, blockType)) return;
        asked = true;
        try {
          await loadLanguages();
          // Only drawn again. A transaction has the editor's other plugins look at the text, and one adds a line after a
          // last block of code: a text that was only opened would be saved as changed
          if (!view.isDestroyed) view.updateState(view.state);
        } catch (error) {
          createLogger('code-highlight').warn('Code has no colours: its languages could not be loaded', { error });
        }
      }
      void loadForCode();
      return { update: () => void loadForCode() };
    },
  });
}
