// The time a server page is being rendered. Server components render once per
// request (see the root layout), so this is stable for that render; client
// components must not use it.
export function requestTime(): number {
  return Date.now();
}
