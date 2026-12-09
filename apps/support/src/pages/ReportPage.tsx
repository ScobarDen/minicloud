// /report: количество серверов по тарифам и статусам
// (GET /api/v1/support/reports/status-summary, GROUP BY, построенный через
// QueryBuilder из TypeORM в apps/api/src/support/support.service.ts).
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { StatusBadge } from '../components/StatusBadge';

export function ReportPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['support', 'report', 'status-summary'],
    queryFn: () => api.support.statusSummary(),
  });

  return (
    <section>
      <h1>Servers by plan and status</h1>
      {isLoading && <p>Loading…</p>}
      {error && <p className="form__error">{error.message}</p>}
      {data && (
        <table className="table">
          <thead>
            <tr>
              <th>Plan</th>
              <th>Status</th>
              <th>Count</th>
            </tr>
          </thead>
          <tbody>
            {data.map((row) => (
              <tr key={`${row.planId}-${row.status}`}>
                <td>{row.planName}</td>
                <td>
                  <StatusBadge status={row.status} />
                </td>
                <td>{row.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
