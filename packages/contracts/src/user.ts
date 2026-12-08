// Public view of a user. passwordHash lives only in the api's UserEntity and
// never crosses the wire, which is why it is absent here on purpose.

export const USER_ROLES = ['customer', 'support'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export interface User {
  id: string;
  email: string;
  role: UserRole;
  createdAt: string;
}
