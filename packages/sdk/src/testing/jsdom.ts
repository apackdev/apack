/** What jsdom leaves out of a browser and a component calls. Nothing is laid out there, so none of it has anything to do. */
export function fillInBrowser(): void {
  if (typeof Element === 'undefined') return;
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  globalThis.CSS ??= { escape: (text: string) => text.replace(/[^\w-]/g, (letter) => `\\${letter}`) } as typeof CSS;
  const missing: Partial<Element> = {
    scrollIntoView() {},
    scrollTo() {},
    hasPointerCapture: () => false,
    setPointerCapture() {},
    releasePointerCapture() {},
  };
  // A text editor asks where its cursor is
  Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => new DOMRect() });
  for (const [name, method] of Object.entries(missing)) {
    if (!(name in Element.prototype)) Object.assign(Element.prototype, { [name]: method });
  }
}
