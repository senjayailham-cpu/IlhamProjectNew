import { getAuth } from 'firebase/auth';

/**
 * Performs a fetch request attaching the current Firebase ID token (when signed in)
 * in the Authorization Bearer header without forcing unnecessary token refreshes.
 */
export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  try {
    const user = getAuth().currentUser;
    if (user) {
      const token = await user.getIdToken();
      if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }
  } catch {
    // Allow callers to handle unauthenticated / offline fallback gracefully
  }

  return fetch(input, {
    ...init,
    headers,
  });
}
