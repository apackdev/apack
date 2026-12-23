/**
 * What jsdom leaves out of a browser and a component calls. Nothing is laid out there, so none of it has anything to do.
 *
 * And a click is heard however soon it comes. Vue passes over a listener made in the millisecond an event was first heard
 * in, as one the event was not meant for: it keeps that time on the event, as `_vts`. A person never clicks something as
 * new as that, and a spec does all the time, so here every event is later than whatever is drawn.
 */
export function fillInBrowser(): void {
  if (typeof Element === 'undefined') return;
  Object.defineProperty(Event.prototype, '_vts', { configurable: true, get: () => Infinity, set: () => {} });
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
  for (const [name, method] of Object.entries(missing)) {
    if (!(name in Element.prototype)) Object.assign(Element.prototype, { [name]: method });
  }
}
