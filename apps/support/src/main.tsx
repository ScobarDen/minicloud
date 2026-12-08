// Entry point of the support console (loaded by index.html). Sets up the
// providers every page relies on: TanStack Query cache, router, auth session,
// and the shared design tokens.
import '@minicloud/ui-tokens/tokens.css';
import './styles.css';
import { ApiClientError } from '@minicloud/api-client';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { clearTokens } from './api';
import { App } from './App';
import { AuthProvider } from './auth';

const queryClient = new QueryClient({
  // A 401 that survives the api-client's automatic refresh means the session
  // is really over: drop the tokens and start from the login page.
  queryCache: new QueryCache({
    onError: (error) => {
      if (error instanceof ApiClientError && error.status === 401) {
        clearTokens();
        window.location.assign('/login');
      }
    },
  }),
  defaultOptions: {
    // 4xx answers will not change on retry; only retry other failures once.
    queries: {
      retry: (count, error) =>
        !(error instanceof ApiClientError && error.status < 500) && count < 1,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
