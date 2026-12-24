/**
 * A vitest setup file: what was drawn a moment ago hears an event as what was drawn long ago does.
 *
 * Vue passes over a listener that was made in the millisecond an event was first heard in, as one the event was not meant
 * for; it keeps that time on the event, as `_vts`. A person never clicks something as new as that. A spec does it all the
 * time, and whether the click is heard is then up to how fast the machine is. So here every event is later than whatever is
 * drawn, however a spec draws it.
 *
 * Every host package's config lists it, and a pack's has it through `isolatedDataDir()` (`definePackTestConfig`).
 */
Object.defineProperty(Event.prototype, '_vts', { configurable: true, get: () => Infinity, set: () => {} });

export {};
