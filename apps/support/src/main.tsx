// Точка входа консоли поддержки (загружается из index.html). Настраивает
// провайдеры, на которые опирается каждая страница: кэш TanStack Query, роутер,
// сессию авторизации и общие дизайн-токены.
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
  // 401, оставшийся после автоматического refresh в api-client, означает, что
  // сессия действительно закончилась: сбрасываем токены и начинаем со страницы входа.
  queryCache: new QueryCache({
    onError: (error) => {
      if (error instanceof ApiClientError && error.status === 401) {
        clearTokens();
        window.location.assign('/login');
      }
    },
  }),
  defaultOptions: {
    // Ответ 4xx при повторе не изменится; остальные ошибки повторяем один раз.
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
