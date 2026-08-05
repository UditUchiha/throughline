import { APIConnectionError, APIError, APIUserAbortError } from 'openai';

/**
 * True when a failure is about this credential rather than the request, so the next
 * key in a failover chain may succeed. 400/404 follow the request to every hop; 401/403
 * do not, because each hop is a different credential with its own permissions.
 */
export function isRetryableProviderError(error: unknown): boolean {
  // Must come first: APIUserAbortError extends APIError with no status. An abort is the
  // run's deadline or the client leaving, not a provider fault.
  if (error instanceof APIUserAbortError) return false;

  // APIConnectionError (no status) lands here too: an unreachable provider is one to leave.
  if (error instanceof APIError) {
    if (error.status === undefined || error.status >= 500) return true;
    return error.status === 429 || error.status === 401 || error.status === 403;
  }

  return error instanceof APIConnectionError;
}
