// /servers/:id: один сервер с полной историей ServerEvent (кто, из какого
// статуса в какой и когда его перевёл) и действием "retry provisioning"
// для серверов в статусе failed (POST /api/v1/support/servers/:id/retry).
import { SETTLED_STATUSES } from '@minicloud/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { RetryButton } from '../components/RetryButton';
import { StatusBadge } from '../components/StatusBadge';

export function ServerPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();

  const server = useQuery({
    // Ключи иерархические: ['server', id] — префикс ['server', id, 'events'],
    // поэтому инвалидация ['server', id] обновляет обе queries сразу.
    queryKey: ['server', id],
    queryFn: () => api.servers.get(id),
    // В консоли нет SSE: пока worker занят (pending, provisioning, ...),
    // опрашиваем каждые 3 с и прекращаем, когда статус устоится.
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status && SETTLED_STATUSES.includes(status) ? false : 3000;
    },
  });
  const events = useQuery({
    queryKey: ['server', id, 'events'],
    queryFn: () => api.servers.events(id),
    refetchInterval: server.data && SETTLED_STATUSES.includes(server.data.status) ? false : 3000,
  });

  const retry = useMutation({
    mutationFn: () => api.support.retry(id),
    // После mutation кэш не патчится вручную: изменившееся помечается как stale,
    // и queries заново получают актуальные данные из api.
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['server', id] }),
        queryClient.invalidateQueries({ queryKey: ['support', 'servers'] }),
      ]),
  });

  if (server.isLoading) return <p>Loading…</p>;
  if (server.error) return <p className="form__error">{server.error.message}</p>;
  if (!server.data) return null;
  const s = server.data;

  return (
    <section>
      <p>
        <Link to="/servers">← All servers</Link>
      </p>
      <div className="card">
        <h1>
          {s.name} <StatusBadge status={s.status} />
        </h1>
        <dl className="details">
          <dt>Id</dt>
          <dd>{s.id}</dd>
          <dt>Owner</dt>
          <dd>{s.ownerId}</dd>
          <dt>Plan</dt>
          <dd>{s.planId}</dd>
          <dt>IP</dt>
          <dd>{s.ip ?? '—'}</dd>
          <dt>Created</dt>
          <dd>{new Date(s.createdAt).toLocaleString()}</dd>
        </dl>
        <RetryButton server={s} pending={retry.isPending} onRetry={() => retry.mutate()} />
        {retry.error && <p className="form__error">{retry.error.message}</p>}
      </div>

      <h2>History</h2>
      <table className="table">
        <thead>
          <tr>
            <th>When</th>
            <th>From</th>
            <th>To</th>
            <th>Actor</th>
          </tr>
        </thead>
        <tbody>
          {events.data?.map((event) => (
            <tr key={event.id}>
              <td>{new Date(event.createdAt).toLocaleString()}</td>
              <td>{event.fromStatus ? <StatusBadge status={event.fromStatus} /> : '—'}</td>
              <td>
                <StatusBadge status={event.toStatus} />
              </td>
              <td>{event.actor}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
