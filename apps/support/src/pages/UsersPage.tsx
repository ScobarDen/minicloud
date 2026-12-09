// /users: поиск клиентов и сотрудников по e-mail (GET /api/v1/support/users).
// Фильтры хранятся в URL (?q=&page=), поэтому сотрудник поддержки может вставить
// в тикет ссылку именно на этот поиск.
import { api } from '../api';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { Pager } from '../components/Pager';
import { userSearchSchema, type UserSearchForm } from '../schemas';

const LIMIT = 20;

export function UsersPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Number(params.get('page') ?? 1);

  const { register, handleSubmit } = useForm<UserSearchForm>({
    resolver: zodResolver(userSearchSchema),
    values: { q },
  });
  const { data, isLoading, error } = useQuery({
    queryKey: ['support', 'users', { q, page }],
    queryFn: () => api.support.users({ q, page, limit: LIMIT }),
    placeholderData: keepPreviousData,
  });

  return (
    <section>
      <h1>Users</h1>
      <form
        className="toolbar"
        onSubmit={handleSubmit((form) => setParams({ q: form.q, page: '1' }))}
      >
        <input placeholder="Part of an e-mail" {...register('q')} />
        <button className="button button--primary">Search</button>
      </form>
      {isLoading && <p>Loading…</p>}
      {error && <p className="form__error">{error.message}</p>}
      {data && (
        <>
          <table className="table">
            <thead>
              <tr>
                <th>E-mail</th>
                <th>Role</th>
                <th>Registered</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((user) => (
                <tr key={user.id}>
                  <td>{user.email}</td>
                  <td>{user.role}</td>
                  <td>{new Date(user.createdAt).toLocaleString()}</td>
                  <td>
                    <Link to={`/servers?q=${encodeURIComponent(user.email)}`}>Servers →</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager {...data} onPage={(p) => setParams({ q, page: String(p) })} />
        </>
      )}
    </section>
  );
}
