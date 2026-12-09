// Схемы zod для всех форм консоли. Одна схема даёт и валидацию в рантайме
// (через zodResolver в react-hook-form), и TypeScript-тип значений формы через
// z.infer, поэтому они никогда не расходятся.
import { SERVER_STATUSES } from '@minicloud/api-client';
import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Enter a valid e-mail'),
  // Повторяет CredentialsDto из api (min 8), чтобы пользователь увидел ошибку
  // до запроса, а не получил 400 после него.
  password: z.string().min(8, 'At least 8 characters'),
});
export type LoginForm = z.infer<typeof loginSchema>;

export const userSearchSchema = z.object({
  q: z.string().trim().max(255),
});
export type UserSearchForm = z.infer<typeof userSearchSchema>;

export const serverSearchSchema = z.object({
  q: z.string().trim().max(255),
  // '' — это вариант «любой статус» в select.
  status: z.union([z.enum(SERVER_STATUSES), z.literal('')]),
});
export type ServerSearchForm = z.infer<typeof serverSearchSchema>;
