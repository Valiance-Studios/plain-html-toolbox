/**
 * The first element in `root` that matches `selector`. The markup is the app's own, so a missing element is a bug,
 * and it throws rather than returning `null`.
 */
export function requireElement<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Cannot find required element. "${selector}" query returned empty.`);
  }

  return element;
}
