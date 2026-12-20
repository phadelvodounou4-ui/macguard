/**
 * Transport HTTP utilise par le client routeur.
 *
 * - Sur Android (application autonome) : plugin natif `RouterHttp` (Java),
 *   car la WebView interdit les requetes cross-origin vers la box (pas de CORS).
 * - Ailleurs (tests Node, navigateur) : `fetch` standard.
 */

export interface HttpRequestSpec {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
  timeoutMs: number;
}

export interface HttpResponseSpec {
  status: number;
  statusText: string;
  body: string;
  setCookies: string[];
}

export type HttpTransport = (request: HttpRequestSpec) => Promise<HttpResponseSpec>;

/** Transport base sur `fetch` (tests Node). La WebView n'expose pas Set-Cookie. */
export function createFetchTransport(): HttpTransport {
  return async (request) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), request.timeoutMs);
    try {
      const init: RequestInit = {
        method: request.method,
        headers: request.headers,
        redirect: 'follow',
        signal: controller.signal,
      };
      if (request.body !== null) init.body = request.body;
      const response = await fetch(request.url, init);
      const body = await response.text();
      let setCookies: string[] = [];
      const headers = response.headers as Headers & { getSetCookie?: () => string[] };
      if (typeof headers.getSetCookie === 'function') {
        setCookies = headers.getSetCookie();
      } else {
        const raw = headers.get('set-cookie');
        if (raw) setCookies = [raw];
      }
      return {
        status: response.status,
        statusText: response.statusText || '',
        body,
        setCookies,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('délai dépassé');
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('délai dépassé');
      }
      const cause = (err as { cause?: unknown })?.cause;
      const detail =
        cause instanceof Error && cause.message
          ? cause.message
          : err instanceof Error && err.message
            ? err.message
            : 'erreur réseau';
      throw new Error(detail);
    } finally {
      clearTimeout(timer);
    }
  };
}
