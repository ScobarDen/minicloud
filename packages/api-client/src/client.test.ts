// Проверяет два поведения, на которые опирается каждый фронтенд: обновление токена
// с повтором запроса при 401 и превращение тела ApiError в ApiClientError.
import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './client';
import { ApiClientError } from './errors';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('createApiClient', () => {
  it('refreshes the token once and replays the request after 401', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(401, { statusCode: 401, message: 'expired' }))
      .mockResolvedValueOnce(json(200, []));
    const client = createApiClient({
      fetch: fetchMock,
      getAccessToken: () => 'old',
      refreshAccessToken: async () => 'new',
    });

    await expect(client.plans.list()).resolves.toEqual([]);
    const secondCall = fetchMock.mock.calls[1]?.[1];
    expect((secondCall?.headers as Record<string, string>).Authorization).toBe('Bearer new');
  });

  it('throws ApiClientError with the api error envelope', async () => {
    const body = {
      statusCode: 409,
      error: 'Conflict',
      message: 'Cannot move server from "pending" to "stopping"',
      path: '/api/v1/servers/1/stop',
      timestamp: '2026-01-01T00:00:00.000Z',
    };
    const client = createApiClient({ fetch: async () => json(409, body) });

    const error = await client.servers.stop('1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiClientError);
    expect((error as ApiClientError).status).toBe(409);
  });

  it('sends the idempotency key header when ordering a server', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(202, { id: 's1' }));
    const client = createApiClient({ fetch: fetchMock });

    await client.servers.create({ name: 'web-1', planId: 'starter' }, 'key-123');
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBe('key-123');
  });
});
