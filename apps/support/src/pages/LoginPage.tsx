// /login: форма e-mail + пароль для сотрудников поддержки. react-hook-form держит
// поля неконтролируемыми (без перерендера на каждое нажатие), zodResolver
// подключает общую loginSchema в качестве валидатора.
import { ApiClientError } from '@minicloud/api-client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { loginSchema, type LoginForm } from '../schemas';

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: 'support@minicloud.local', password: '' },
  });

  if (user) return <Navigate to="/servers" replace />;

  const onSubmit = handleSubmit(async ({ email, password }) => {
    setError(null);
    try {
      await login(email, password);
      navigate('/servers');
    } catch (e) {
      setError(e instanceof ApiClientError || e instanceof Error ? e.message : 'Login failed');
    }
  });

  return (
    <main className="page page--narrow">
      <h1>Support login</h1>
      <form className="card form" onSubmit={onSubmit} noValidate>
        <label className="form__field">
          E-mail
          <input type="email" {...register('email')} />
          <small className="form__error">{formState.errors.email?.message}</small>
        </label>
        <label className="form__field">
          Password
          <input type="password" {...register('password')} />
          <small className="form__error">{formState.errors.password?.message}</small>
        </label>
        {error && <p className="form__error">{error}</p>}
        <button className="button button--primary" disabled={formState.isSubmitting}>
          Log in
        </button>
      </form>
    </main>
  );
}
