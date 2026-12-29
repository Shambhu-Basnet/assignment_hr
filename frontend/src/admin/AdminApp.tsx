import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { linkTo } from '../router';
import './admin.css';
import { login, setToken, useToken } from './api';
import { Bookings } from './Bookings';
import { Concerts } from './Concerts';
import { Overview } from './Overview';

const PAGES = [
  { path: '/admin', label: 'Overview', Page: Overview },
  { path: '/admin/concerts', label: 'Concerts', Page: Concerts },
  { path: '/admin/bookings', label: 'Bookings', Page: Bookings },
];

export default function AdminApp({ path }: { path: string }) {
  const signedIn = useToken() !== null;
  const queryClient = useQueryClient();
  if (!signedIn) return <SignIn />;

  const { Page, ...current } = PAGES.find((p) => p.path === path.replace(/\/$/, '')) ?? PAGES[0]!;
  return (
    <>
      <header className="bar">
        <a className="brand" {...linkTo('/admin')}>
          Box Office Admin
        </a>
        <nav aria-label="Admin">
          {PAGES.map((p) => (
            <a
              key={p.path}
              aria-current={p.path === current.path ? 'page' : undefined}
              {...linkTo(p.path)}
            >
              {p.label}
            </a>
          ))}
        </nav>
        <div className="bar-end">
          <a {...linkTo('/')}>View shop</a>
          <button
            onClick={() => {
              setToken(null);
              queryClient.removeQueries({ queryKey: ['admin'] });
            }}
          >
            Sign out
          </button>
        </div>
      </header>
      <main className="admin">
        <Page />
      </main>
    </>
  );
}

function SignIn() {
  const [password, setPassword] = useState('');
  const signIn = useMutation({ mutationFn: login, onSuccess: ({ token }) => setToken(token) });
  return (
    <main className="signin">
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          signIn.mutate(password);
        }}
      >
        <h1>Box Office Admin</h1>
        <label className="field">
          Password
          <input
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {signIn.isError && (
          <p role="alert" className="notice bad">
            {signIn.error.message}
          </p>
        )}
        <button className="primary" disabled={signIn.isPending}>
          {signIn.isPending ? 'Signing in…' : 'Sign in'}
        </button>
        <a {...linkTo('/')}>Back to the shop</a>
      </form>
    </main>
  );
}
