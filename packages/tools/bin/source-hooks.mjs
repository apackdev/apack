// Resolve hooks for the CLI run from a checkout. The CLI's own code, and the workspace packages it is made of, read the
// @apackdev/* packages' source (the @apackdev/source condition in their package.json exports). Everything else this
// process imports belongs to a pack, which is built against those packages' dist wherever it lives, this checkout
// included: the condition is taken away from it, for a process whose NODE_OPTIONS sets it for every import.
const SOURCE_CONDITION = '@apackdev/source';
/** A workspace package's source, relative to the checkout */
const OWN_CODE = /^packages\/(?:apack-[^/]+|sdk|ui|host|tools)\/(?!dist\/)/;

let checkout = '';

/** @param {{ checkout: string }} data file URL of the checkout, with a trailing slash */
export function initialize(data) {
  checkout = data.checkout;
}

export function resolve(specifier, context, next) {
  if (!specifier.startsWith('@apackdev/')) return next(specifier, context);
  const importer = context.parentURL ?? '';
  const own = importer.startsWith(checkout) && OWN_CODE.test(importer.slice(checkout.length));
  const conditions = context.conditions.filter((condition) => condition !== SOURCE_CONDITION);
  return next(specifier, { ...context, conditions: own ? [...conditions, SOURCE_CONDITION] : conditions });
}
