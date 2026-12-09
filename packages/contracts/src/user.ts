// Публичное представление пользователя. passwordHash живёт только в UserEntity
// api и никогда не передаётся по сети, поэтому здесь его намеренно нет.

export const USER_ROLES = ['customer', 'support'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export interface User {
  id: string;
  email: string;
  role: UserRole;
  createdAt: string;
}
