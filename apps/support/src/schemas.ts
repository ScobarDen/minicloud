// zod schemas of every form in the console. One schema gives both runtime
// validation (through zodResolver in react-hook-form) and the TypeScript type
// of the form values via z.infer, so the two can never disagree.
import { SERVER_STATUSES } from '@minicloud/api-client';
import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Enter a valid e-mail'),
  // Mirrors the api's CredentialsDto (min 8), so the user sees the error
  // before the request instead of a 400 after it.
  password: z.string().min(8, 'At least 8 characters'),
});
export type LoginForm = z.infer<typeof loginSchema>;

export const userSearchSchema = z.object({
  q: z.string().trim().max(255),
});
export type UserSearchForm = z.infer<typeof userSearchSchema>;

export const serverSearchSchema = z.object({
  q: z.string().trim().max(255),
  // '' is the "any status" option of the select.
  status: z.union([z.enum(SERVER_STATUSES), z.literal('')]),
});
export type ServerSearchForm = z.infer<typeof serverSearchSchema>;
