import { useEffect, useRef, useState } from 'react';
import type { User } from './api';
import { AuthDialog } from './AuthForm';
import { Icon } from './Icon';
import { linkTo, navigate, usePath } from './router';
import { signOut, useMe } from './session';
import { toast } from './toast';

export function ShopHeader() {
  const me = useMe();
  const path = usePath();
  const [signingIn, setSigningIn] = useState(false);
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="bar">
        <a className="brand" {...linkTo('/')}>
          <Icon name="ticket" />
          Concert Tickets
        </a>
        <nav aria-label="Main">
          {me.data ? (
            <>
              <a
                className="nav-link"
                aria-current={path === '/bookings' ? 'page' : undefined}
                {...linkTo('/bookings')}
              >
                My bookings
              </a>
              <AccountMenu user={me.data} />
            </>
          ) : (
            <button
              className="secondary"
              disabled={me.isPending}
              onClick={() => setSigningIn(true)}
            >
              Sign in
            </button>
          )}
        </nav>
      </header>
      {signingIn && <AuthDialog title="Sign in" onClose={() => setSigningIn(false)} />}
    </>
  );
}

function AccountMenu({ user }: { user: User }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  return (
    <div
      ref={root}
      className="account"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        setOpen(false);
        toggle.current?.focus();
      }}
      onBlur={(e) => {
        // Tabbing past the last item closes it.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={toggle}
        className="account-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="visually-hidden">Account: </span>
        <span className="avatar" aria-hidden="true">
          {Array.from(user.name.trim())[0]?.toUpperCase()}
        </span>
        <span className="who">{user.name}</span>
        <Icon name="down" />
      </button>
      {open && (
        <div className="menu">
          <p>
            <strong>{user.name}</strong>
            <span className="muted">{user.email}</span>
          </p>
          {user.role === 'ADMIN' && <a {...linkTo('/admin')}>Box office admin</a>}
          <button
            onClick={() =>
              void signOut().then(
                () => navigate('/'),
                () => toast('Could not sign you out. Try again.', 'bad'),
              )
            }
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
