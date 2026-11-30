import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const json = (status: number, body: unknown, headers: Record<string, string> = {}): HttpResponseInit => ({
  status,
  jsonBody: body,
  headers: { 'Cache-Control': 'no-store', ...headers },
});

export const redirect = (location: string, maxAge = 0): HttpResponseInit => ({
  status: 302,
  headers: {
    Location: location,
    'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
  },
});

type Handler = (req: HttpRequest, ctx: InvocationContext) => Promise<HttpResponseInit>;

/** Wraps a handler so thrown HttpErrors become JSON responses and anything else a logged 500. */
export const handle =
  (fn: Handler): Handler =>
  async (req, ctx) => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      if (err instanceof HttpError) return json(err.status, { error: err.message });
      ctx.error('Unhandled error', err);
      return json(500, { error: 'Something went wrong.' });
    }
  };

export async function readJson<T = Record<string, unknown>>(req: HttpRequest, maxBytes = 64_000): Promise<T> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, 'Request body is too large.');
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, 'Body must be JSON.');
  }
}
