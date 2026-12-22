// A loop, not `/\/+$/`: that regex takes quadratic time on a long run of slashes.
export function trimTrailingSlashes(url: string): string {
  let end = url.length;
  while (url[end - 1] === "/") end--;
  return url.slice(0, end);
}
