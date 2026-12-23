// A value inside an object, by the names on the way to it: `a.b` is `b` in `a`.

type Values = Record<string, unknown>;

const isValues = (value: unknown): value is Values => typeof value === 'object' && value !== null && !Array.isArray(value);

export function valueAt(from: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((value, name) => (isValues(value) ? value[name] : undefined), from);
}

/** The object with another value there, and everything else as it was */
export function withValueAt(values: Values, key: string, value: unknown): Values {
  const [name, ...rest] = key.split('.');
  if (rest.length === 0) return { ...values, [name]: value };
  const within = values[name];
  return { ...values, [name]: withValueAt(isValues(within) ? within : {}, rest.join('.'), value) };
}
