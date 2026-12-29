import type { User } from '../api';
import { AuthForm } from '../AuthForm';
import { linkTo } from '../router';
import { signOut, useMe } from '../session';
import './admin.css';
import { Bookings } from './Bookings';
import { Concerts } from './Concerts';
import { Overview } from './Overview';

const PAGES = [
  { path: '/admin', label: 'Overview', Page: Overview },
  { path: '/admin/concerts', label: 'Concerts', Page: Concerts },
  { path: '/admin/bookings', label: 'Bookings', Page: Bookings },
];

export default function AdminApp({ path }: { path: string }) {
  // The server checks the role on every request; this only picks what to show.
  const me = useMe();
  if (me.isPending) return <main>Loading…</main>;
  if (me.data?.role !== 'ADMIN') return <Gate user={me.data ?? null} />;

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
          <button onClick={() => void signOut()}>Sign out</button>
        </div>
      </header>
      <main className="admin">
        <Page />
      </main>
    </>
  );
}

function Gate({ user }: { user: User | null }) {
  return (
    <main className="signin">
      <div className="panel">
        <h1>Box Office Admin</h1>
        {user ? (
          <>
            <p>{user.email} does not have admin access.</p>
            <button className="primary" onClick={() => void signOut()}>
              Sign in with another account
            </button>
          </>
        ) : (
          <AuthForm allowRegister={false} />
        )}
        <a {...linkTo('/')}>Back to the shop</a>
      </div>
    </main>
  );
}
