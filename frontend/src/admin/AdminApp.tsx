import type { ComponentType } from 'react';
import type { User } from '../api';
import { AuthForm } from '../AuthForm';
import { Skeleton } from '../LoadState';
import { linkTo, useTitle } from '../router';
import { Icon, type IconName } from '../Icon';
import { signOut, useMe } from '../session';
import { toast } from '../toast';
import './admin.css';
import { Bookings } from './Bookings';
import { Concerts } from './Concerts';
import { Overview } from './Overview';

const PAGES: { path: string; label: string; icon: IconName; Page: ComponentType }[] = [
  { path: '/admin', label: 'Overview', icon: 'chart', Page: Overview },
  { path: '/admin/concerts', label: 'Concerts', icon: 'music', Page: Concerts },
  { path: '/admin/bookings', label: 'Bookings', icon: 'ticket', Page: Bookings },
];

const leave = () =>
  void signOut().catch(() => toast('Could not sign you out. Try again.', 'bad'));

export default function AdminApp({ path }: { path: string }) {
  // The server checks the role on every request; this only picks what to show.
  const me = useMe();
  const { Page, ...current } = PAGES.find((p) => p.path === path.replace(/\/$/, '')) ?? PAGES[0]!;
  useTitle(`${current.label} · Admin`);
  if (me.isPending) {
    return (
      <main className="page">
        <Skeleton rows={3} />
      </main>
    );
  }
  if (me.data?.role !== 'ADMIN') return <Gate user={me.data ?? null} />;

  return (
    <div className="shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="side">
        <a className="brand" {...linkTo('/admin')}>
          <Icon name="ticket" />
          Box Office
        </a>
        <nav aria-label="Admin">
          {PAGES.map((p) => (
            <a
              key={p.path}
              className="nav-link"
              aria-current={p.path === current.path ? 'page' : undefined}
              {...linkTo(p.path)}
            >
              <Icon name={p.icon} />
              {p.label}
            </a>
          ))}
        </nav>
        <div className="side-end">
          <a className="nav-link" {...linkTo('/')}>
            View shop
          </a>
          <button className="nav-link" onClick={leave}>
            Sign out
          </button>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="admin">
        <Page />
      </main>
    </div>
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
            <button className="primary" onClick={leave}>
              Sign in with another account
            </button>
          </>
        ) : (
          <AuthForm />
        )}
        <a {...linkTo('/')}>Back to the shop</a>
      </div>
    </main>
  );
}
