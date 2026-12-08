// Session state of the support console: who is logged in, login and logout.
// App.tsx wraps the router in <AuthProvider>; pages read it via useAuth().
// The role check here is only UX: the real gate is the api's RolesGuard,
// which rejects /support/* for any token whose JWT role is not "support".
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
  /** true until the stored token has been checked on startup */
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
    // A customer's credentials are valid, but useless here: refuse them
    // before storing the tokens, so nothing half-logged-in remains.
    if (result.user.role !== 'support') {
      throw new Error('This console is for the support team only');
    }
    saveTokens(result);
    setUser(result.user);
  }, []);

  const logout = useCallback(() => {
    clearTokens();
    setUser(null);
    // Cached pages of the previous session must not leak to the next one.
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
