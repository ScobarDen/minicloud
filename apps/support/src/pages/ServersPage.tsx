// /servers: поиск по всем серверам по имени, id или e-mail владельца и по статусу
// (GET /api/v1/support/servers, на стороне api — join через QueryBuilder).
// Фильтры хранятся в URL, поэтому работают ссылки вида /servers?status=failed.
import { SERVER_STATUSES } from '@minicloud/api-client';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { Pager } from '../components/Pager';
import { StatusBadge } from '../components/StatusBadge';
import { serverSearchSchema, type ServerSearchForm } from '../schemas';

const LIMIT = 20;

export function ServersPage() {
  const [params, setParams] = useSearchParams();
  const parsed = serverSearchSchema.safeParse({
    q: params.get('q') ?? '',
    status: params.get('status') ?? '',
  });
  const filters: ServerSearchForm = parsed.success ? parsed.data : { q: '', status: '' };
  const page = Number(params.get('page') ?? 1);

  const { register, handleSubmit } = useForm<ServerSearchForm>({
    resolver: zodResolver(serverSearchSchema),
    values: filters,
  });

  // Загрузка списка серверов — в этом репозитории тремя способами:
  //  - support (здесь): TanStack Query. Query key — это ключ кэша; библиотека
  //    сама загружает, кэширует, дедуплицирует и перезапрашивает данные, а
  //    mutation в другом месте лишь сообщает «этот ключ устарел».
  //  - panel: action Pinia store явно вызывает api-client и хранит список в
  //    state; SSE-события патчат этот state вручную.
  //  - site: Nuxt useAsyncData загружает данные на сервере во время SSR, а
  //    браузер переиспользует сериализованный результат вместо повторной загрузки.
  const { data, isLoading, error } = useQuery({
    queryKey: ['support', 'servers', { ...filters, page }],
    queryFn: () =>
      api.support.servers({
        q: filters.q,
        status: filters.status || undefined,
        page,
        limit: LIMIT,
      }),
    // Пока грузится следующая страница, показываем предыдущую: таблица не мерцает.
    placeholderData: keepPreviousData,
  });

  const go = (next: ServerSearchForm, p: number) =>
    setParams({ q: next.q, status: next.status, page: String(p) });

  return (
    <section>
      <h1>Servers</h1>
      <form className="toolbar" onSubmit={handleSubmit((form) => go(form, 1))}>
        <input placeholder="Name, id or owner e-mail" {...register('q')} />
        <select {...register('status')}>
          <option value="">Any status</option>
          {SERVER_STATUSES.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
        <button className="button button--primary">Search</button>
      </form>
      {isLoading && <p>Loading…</p>}
      {error && <p className="form__error">{error.message}</p>}
      {data && (
        <>
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
                <th>Plan</th>
                <th>IP</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((server) => (
                <tr key={server.id}>
                  <td>
                    <Link to={`/servers/${server.id}`}>{server.name}</Link>
                  </td>
                  <td>
                    <StatusBadge status={server.status} />
                  </td>
                  <td>{server.planId}</td>
                  <td>{server.ip ?? '—'}</td>
                  <td>{new Date(server.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager {...data} onPage={(p) => go(filters, p)} />
        </>
      )}
    </section>
  );
}
