// What is read off the screen itself. Each function runs in the app's window, so it uses nothing from outside itself.

/** What opens something over the screen */
export interface Opener {
  /** Finds it on the page */
  selector: string;
  /** What it is called, or the row a right click opens the menu of. With "…" at its end it asks something before it acts */
  name: string;
  by: 'press' | 'right-click';
  /** The same for all that open the same thing, of which a screen has one that is opened */
  kind: string;
  /** It stands around every surface, as the toolbar and the chat do */
  isAround: boolean;
}

/**
 * What opens a menu, a list, a popover or a dialog by a press, and what has a menu for a right click: one of each kind, as
 * the rows of a list have the same
 */
export function findOpeners(): Opener[] {
  const nameOf = (element: Element) => {
    const label = document.querySelector(`label[for="${CSS.escape(element.id || '-')}"]`);
    const named = document.getElementById(element.getAttribute('aria-labelledby') ?? '') ?? label ?? element;
    const name = element.getAttribute('aria-label') || named.textContent?.trim() || element.getAttribute('title') || '';
    return name.trim().replace(/\s+/g, ' ');
  };
  const isReachable = (element: Element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const on = document.elementFromPoint(left + width / 2, top + Math.min(height / 2, 12));
    // One that keeps its room and isn't there, as what a pinned row can't do, leaves its place to what it stands in
    const isThere = getComputedStyle(element).visibility === 'visible';
    return isThere && width >= 4 && height >= 4 && on !== null && (element.contains(on) || on.contains(element));
  };
  const classOf = (element: Element | null) => element?.getAttribute('class') ?? '';
  const openers: Opener[] = [];
  const found = new Set<string>();
  const run = Math.round(performance.now());
  const find = (by: Opener['by'], elements: Iterable<Element>) => {
    for (const element of elements) {
      const attribute = `data-look-${by}`;
      const words = by === 'press' && element.textContent?.trim();
      // The rows of two trees may be drawn alike, and still not have the same menu
      const tree = by === 'right-click' && element.closest('[role="tree"]')?.getAttribute('aria-label');
      const kind = [by, tree, words || classOf(element.querySelector('svg')), classOf(element), classOf(element.parentElement)].join();
      if (found.has(kind) || !isReachable(element)) continue;
      found.add(kind);
      element.setAttribute(attribute, `${run}-${openers.length}`);
      const isAround = element.closest('section[aria-label="Chat"]') !== null || !element.closest('main, aside');
      openers.push({ selector: `[${attribute}="${run}-${openers.length}"]`, name: nameOf(element), by, kind, isAround });
    }
  };
  const OPENS = '[aria-haspopup]:not([aria-haspopup="false"]), [role="combobox"]:not(input)';
  const pressed = [...document.querySelectorAll(`button, ${OPENS}`)].filter(
    (element) => !element.matches(':disabled, [aria-disabled="true"]'),
  );
  find(
    'press',
    pressed.filter((element) => element.matches(OPENS) || nameOf(element).endsWith('…')),
  );
  // A list with one menu for all its rows has it on a row: on the second, as the first is the head of a table, and what a tree
  // keeps the others under. In a tree the first that has no others under it may have another menu
  find(
    'right-click',
    [...document.querySelectorAll('[data-context-menu]')].flatMap((element) => {
      const [first, second = first] = element.querySelectorAll('tr, [role="row"], [role="treeitem"]');
      const leaf = element.querySelector('[role="treeitem"]:not([aria-expanded])');
      return second ? [second, ...(leaf ? [leaf] : [])] : [element];
    }),
  );
  return openers;
}

/** How much is out of sight in what scrolls around the element that `selector` finds, or in it */
export function outOfSight(selector: string): number {
  for (let at = document.querySelector(selector); at; at = at.parentElement)
    if (at.scrollHeight > at.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(at).overflowY))
      return at.scrollHeight - at.clientHeight;
  return 0;
}

export interface SlightScroll {
  element: string;
  way: 'down' | 'across';
  by: number;
}

/** What scrolls by less than a row. Hardly anything is that much too long: something in it is larger than its place */
export function slightScrolls(): SlightScroll[] {
  const A_ROW = 32;
  return [...document.body.querySelectorAll('*')].flatMap((element) => {
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return [];
    const { overflowX, overflowY } = getComputedStyle(element);
    const name = `${element.tagName.toLowerCase()} ${element.getAttribute('class') ?? ''}`.trim().slice(0, 160);
    const ways: [SlightScroll['way'], string, number][] = [
      ['down', overflowY, element.scrollHeight - element.clientHeight],
      ['across', overflowX, element.scrollWidth - element.clientWidth],
    ];
    // A pixel is what is lost where a size is not a whole number
    return ways
      .filter(([, overflow, by]) => /auto|scroll/.test(overflow) && by > 1 && by < A_ROW)
      .map(([way, , by]) => ({ element: name, way, by }));
  });
}

export interface FaintText {
  text: string;
  /** Its contrast with what is behind it. 4.5 is enough for a text of this size, 3 for a large one */
  contrast: number;
  size: number;
  color: string;
  on: string;
  element: string;
  times: number;
}

/** The texts on the screen that are too faint to read, each on the ground it is really drawn on */
export function faintTexts(): FaintText[] {
  type Color = [number, number, number, number];
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const parse = (css: string): Color => {
    const channels = /rgba?\(([^)]+)\)/
      .exec(css)?.[1]
      .split(/[\s,/]+/)
      .filter(Boolean);
    if (channels) {
      const [red, green, blue, alpha = '1'] = channels;
      return [Number(red), Number(green), Number(blue), alpha.endsWith('%') ? parseFloat(alpha) / 100 : Number(alpha)];
    }
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = css;
    pen.fillRect(0, 0, 1, 1);
    const [red, green, blue, alpha] = pen.getImageData(0, 0, 1, 1).data;
    return [red, green, blue, alpha / 255];
  };
  const over = ([r, g, b, a]: Color, [R, G, B]: Color): Color => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a), 1];
  const brightness = (color: Color) => {
    const [red, green, blue] = color.slice(0, 3).map((channel) => {
      const part = channel / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const contrastOf = (a: Color, b: Color) => {
    const [dark, bright] = [brightness(a), brightness(b)].sort((x, y) => x - y);
    return (bright + 0.05) / (dark + 0.05);
  };
  const page = parse(getComputedStyle(document.body).backgroundColor);
  /** What is behind an element, from the last opaque ground up, and nothing where a picture is */
  const groundOf = (element: Element): Color | undefined => {
    const layers: Color[] = [];
    for (let at: Element | null = element; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.backgroundImage !== 'none') return undefined;
      const color = parse(style.backgroundColor);
      if (color[3] > 0) layers.push(color);
      if (color[3] === 1) break;
    }
    return layers.reduceRight((below, layer) => over(layer, below), page[3] > 0 ? page : [255, 255, 255, 1]);
  };

  const found = new Map<string, FaintText>();
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const node = texts.currentNode;
    const element = node.parentElement;
    const text = node.textContent?.trim();
    if (!text || !element?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (element.closest('script, style, [inert], :disabled, [aria-disabled="true"], [data-disabled]')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const { width, height } = range.getBoundingClientRect();
    const style = getComputedStyle(element);
    // What only a screen reader is told is a pixel large
    if (width < 2 || height < 2 || style.clipPath !== 'none' || style.clip !== 'auto') continue;
    const ground = groundOf(element);
    if (!ground) continue;
    const color = parse(style.color);
    for (let at: Element | null = element; at; at = at.parentElement) color[3] *= Number(getComputedStyle(at).opacity);
    const size = parseFloat(style.fontSize);
    const isLarge = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    const contrast = contrastOf(over(color, ground), ground);
    if (contrast >= (isLarge ? 3 : 4.5) - 0.005) continue;
    const on = ground.slice(0, 3).map(Math.round).join(' ');
    const key = `${style.color} ${on} ${element.className}`;
    const known = found.get(key);
    if (known) known.times++;
    else {
      const name = `${element.tagName.toLowerCase()} ${element.getAttribute('class') ?? ''}`.trim().slice(0, 120);
      found.set(key, {
        text: text.slice(0, 40),
        contrast: Number(contrast.toFixed(2)),
        size,
        color: style.color,
        on,
        element: name,
        times: 1,
      });
    }
  }
  return [...found.values()].sort((a, b) => a.contrast - b.contrast);
}

/** Resolves once nothing on the screen has changed for a moment and nothing moves any more, or once it has gone on for too long to wait for */
export function settled(): Promise<void> {
  const [QUIET, LONGEST] = [250, 4_000];
  return new Promise((resolve) => {
    const began = performance.now();
    let changed = began;
    const observer = new MutationObserver(() => {
      changed = performance.now();
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    const isMoving = () =>
      document
        .getAnimations()
        .some(({ playState, effect }) => playState === 'running' && effect?.getComputedTiming().iterations !== Infinity);
    const look = () => {
      const now = performance.now();
      if ((now - changed < QUIET || isMoving()) && now - began < LONGEST) return void setTimeout(look, 50);
      observer.disconnect();
      resolve();
    };
    look();
  });
}
