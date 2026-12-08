// Pinia store (options style: state / getters / actions) for the logged-in
// customer. LoginView calls login(), api.ts calls refresh() on a 401, App.vue
// watches isAuthenticated to open or close the live SSE stream.
// Tokens live in localStorage so a page reload keeps the session.
import type { User } from '@minicloud/api-client';
import { defineStore } from 'pinia';
import { anonymousApi, api } from '../api';

const ACCESS_KEY = 'minicloud.panel.accessToken';
const REFRESH_KEY = 'minicloud.panel.refreshToken';

// Several requests can hit 401 at the same moment; they all await one
// refresh call instead of each spending the refresh token separately.
let refreshing: Promise<string | null> | null = null;

export const useAuthStore = defineStore('auth', {
  state: () => ({
    accessToken: localStorage.getItem(ACCESS_KEY),
    refreshToken: localStorage.getItem(REFRESH_KEY),
    user: null as User | null,
  }),

  getters: {
    isAuthenticated: (state) => Boolean(state.accessToken),
  },

  actions: {
    async login(email: string, password: string): Promise<User> {
      const response = await api.auth.login({ email, password });
      this.setTokens(response.accessToken, response.refreshToken);
      this.user = response.user;
      return response.user;
    },

    /** After a reload only tokens survive; ask the api who we are. */
    async restoreUser(): Promise<void> {
      try {
        this.user = await api.auth.me();
      } catch {
        this.logout();
      }
    },

    refresh(): Promise<string | null> {
      refreshing ??= this.renewTokens().finally(() => {
        refreshing = null;
      });
      return refreshing;
    },

    async renewTokens(): Promise<string | null> {
      if (!this.refreshToken) return null;
      try {
        const tokens = await anonymousApi.auth.refresh(this.refreshToken);
        this.setTokens(tokens.accessToken, tokens.refreshToken);
        return tokens.accessToken;
      } catch {
        this.logout();
        return null;
      }
    },

    setTokens(accessToken: string, refreshToken: string): void {
      this.accessToken = accessToken;
      this.refreshToken = refreshToken;
      localStorage.setItem(ACCESS_KEY, accessToken);
      localStorage.setItem(REFRESH_KEY, refreshToken);
    },

    logout(): void {
      this.accessToken = null;
      this.refreshToken = null;
      this.user = null;
      localStorage.removeItem(ACCESS_KEY);
      localStorage.removeItem(REFRESH_KEY);
    },
  },
});
