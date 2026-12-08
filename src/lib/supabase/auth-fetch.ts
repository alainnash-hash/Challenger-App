// Supabase limits session refreshes per address, and every member's refresh comes from our server, so a busy few
// minutes can answer 429. Supabase's client treats a 429 as final and deletes the session once the access token has
// expired, which signs the member out (auth-js 2.120, _callRefreshToken). Passing it on as a 5xx would make the client
// retry with backoff for up to 30 s, so the 429 stays as it is (fails fast) and instead the cookie writer ignores the
// deletion that follows: the member keeps their session and the next visit refreshes it (8 Dec).
export function rateLimitGuard() {
  let limited = false;
  const guardedFetch: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (response.status === 429 && new URL(url).pathname.endsWith("/auth/v1/token")) limited = true;
    return response;
  };
  return {
    fetch: guardedFetch,
    // Cookie writes to keep: none at all after a rate-limited refresh (it can only be the deletion).
    keep: <T>(cookies: T[]) => (limited ? [] : cookies),
  };
}
