// Состояние сессии консоли поддержки: кто залогинен, вход и выход.
// App.tsx оборачивает роутер в <AuthProvider>; страницы читают его через useAuth().
// Проверка роли здесь нужна только для UX: настоящая защита — RolesGuard в api,
// который отклоняет /support/* для любого токена, чья роль в JWT не "support".
import type { User } from '@minicloud/api-client';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, clearTokens, hasTokens, saveTokens } from './api';

interface AuthState {
  user: User | null;
  /** true, пока сохранённый токен не проверен при запуске */
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(hasTokens());

  useEffect(() => {
    if (!hasTokens()) return;
    api.auth
      .me()
      .then((me) => (me.role === 'support' ? setUser(me) : clearTokens()))
      .catch(() => clearTokens())
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const result = await api.auth.login({ email, password });
    // Учётные данные клиента валидны, но здесь бесполезны: отклоняем их до
    // сохранения токенов, чтобы не осталось полузалогиненного состояния.
    if (result.user.role !== 'support') {
      throw new Error('This console is for the support team only');
    }
    saveTokens(result);
    setUser(result.user);
  }, []);

  const logout = useCallback(() => {
    clearTokens();
    setUser(null);
    // Закэшированные страницы предыдущей сессии не должны утечь в следующую.
    queryClient.clear();
  }, [queryClient]);

  const value = useMemo(() => ({ user, loading, login, logout }), [user, loading, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
