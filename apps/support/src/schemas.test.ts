// The zod schemas guard what reaches the api from the console forms.
import { describe, expect, it } from 'vitest';
import { loginSchema, serverSearchSchema } from './schemas';

describe('form schemas', () => {
  it('rejects a bad e-mail and a short password', () => {
    const result = loginSchema.safeParse({ email: 'nope', password: '123' });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path[0])).toEqual(['email', 'password']);
  });

  it('accepts only known statuses or "any"', () => {
    expect(serverSearchSchema.safeParse({ q: '', status: '' }).success).toBe(true);
    expect(serverSearchSchema.safeParse({ q: '', status: 'failed' }).success).toBe(true);
    expect(serverSearchSchema.safeParse({ q: '', status: 'exploded' }).success).toBe(false);
  });
});
