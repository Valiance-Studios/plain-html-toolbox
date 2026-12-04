/**
 * Whether `value` is one of `values`, such as a stored setting or a radio button's value that should name a known
 * choice.
 */
export function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return values.includes(value as T);
}
