import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { getConcerts, type Concert } from './api';
import { BookingPanel } from './BookingPanel';
import { AuthForm } from './AuthForm';
import { Dialog } from './Dialog';
import { dateParts, formatCountdown, formatDate, formatUsd } from './format';
import { Icon } from './Icon';
import { PosterArt, posterStyle } from './PosterArt';
import { MyBookings } from './MyBookings';
import { linkTo, navigate, usePath } from './router';
import { signOut, useMe } from './session';

// Buyers never download the admin code.
const AdminApp = lazy(() => import('./admin/AdminApp'));

export function App() {
  const path = usePath();
  if (/^\/admin(\/|$)/.test(path)) {
    return (
      <Suspense fallback={<main>Loading…</main>}>
        <AdminApp path={path} />
      </Suspense>
    );
  }
  if (path === '/bookings') {
    return (
      <>
        <ShopHeader />
        <MyBookings />
      </>
    );
  }
  return <Shop path={path} />;
}

function ShopHeader() {
  const me = useMe();
  const [signingIn, setSigningIn] = useState(false);
  return (
    <>
      <header className="bar">
        <a className="brand" {...linkTo('/')}>
          <Icon name="ticket" />
          Concert Tickets
        </a>
        {me.data ? (
          <div className="bar-end">
            <span className="who" title={me.data.email}>
              {me.data.name}
            </span>
            {me.data.role === 'ADMIN' && <a {...linkTo('/admin')}>Admin</a>}
            <a {...linkTo('/bookings')}>My bookings</a>
            <button onClick={() => void signOut().then(() => navigate('/'))}>Sign out</button>
          </div>
        ) : (
          <div className="bar-end">
            <button disabled={me.isPending} onClick={() => setSigningIn(true)}>
              Sign in
            </button>
          </div>
        )}
      </header>
      {signingIn && (
        <Dialog title="Sign in" onClose={() => setSigningIn(false)}>
          <AuthForm onDone={() => setSigningIn(false)} />
        </Dialog>
      )}
    </>
  );
}

function Shop({ path }: { path: string }) {
  const concerts = useQuery({ queryKey: ['concerts'], queryFn: getConcerts });
  const concertId = /^\/concerts\/([^/]+)\/?$/.exec(path)?.[1];
  const concert = concerts.data?.find((c) => c.id === concertId);

  return (
    <>
      <ShopHeader />

      {concerts.isPending && <LoadingPage />}
      {concerts.isError && !concerts.data && (
        <main>
          <p role="alert" className="notice bad">
            Could not load concerts. <button onClick={() => concerts.refetch()}>Try again</button>
          </p>
        </main>
      )}
      {concerts.data &&
        (concert ? (
          <ConcertPage concert={concert} />
        ) : path === '/' ? (
          <ConcertList concerts={concerts.data} />
        ) : (
          <main>
            <h1>Page not found</h1>
            <p className="lead">
              This concert may have been removed. <a {...linkTo('/')}>See all concerts</a>
            </p>
          </main>
        ))}
    </>
  );
}

/** The next concert people can still buy tickets for, or simply the next one. */
function pickFeatured(concerts: Concert[]): Concert | undefined {
  const upcoming = concerts.filter((c) => Date.parse(c.startsAt) > Date.now());
  return upcoming.find((c) => c.fromCents !== null) ?? upcoming[0] ?? concerts[0];
}

function ConcertList({ concerts }: { concerts: Concert[] }) {
  const featured = pickFeatured(concerts);
  if (!featured) {
    return (
      <main>
        <h1>Concerts</h1>
        <p className="lead">Nothing is on sale yet. Check back soon.</p>
      </main>
    );
  }
  return (
    <>
      <Hero concert={featured}>
        <a className="hero-cta" {...linkTo(`/concerts/${featured.id}`)}>
          {featured.fromCents === null
            ? 'Sold out: see details'
            : `Get tickets from ${formatUsd(featured.fromCents)}`}
        </a>
      </Hero>
      <main>
        <h2 className="section-title">All concerts</h2>
        <ul className="events">
          {concerts.map((c) => (
            <li key={c.id}>
              <a className="event" style={posterStyle(c.poster)} {...linkTo(`/concerts/${c.id}`)}>
                <DateBlock iso={c.startsAt} />
                <div className="event-art">
                  <PosterArt poster={c.poster} />
                </div>
                <div className="event-info">
                  <h3>{c.name}</h3>
                  <Facts concert={c} />
                </div>
                <div className="event-buy">
                  {c.fromCents === null ? (
                    <p className="scarce">Sold out</p>
                  ) : (
                    <>
                      <p>
                        From <strong>{formatUsd(c.fromCents)}</strong>
                      </p>
                      <span className="cta">Get tickets</span>
                    </>
                  )}
                </div>
              </a>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}

function ConcertPage({ concert }: { concert: Concert }) {
  return (
    <>
      <Hero concert={concert} back />
      <main style={posterStyle(concert.poster)}>
        {/* The key resets the order when the concert changes. */}
        <BookingPanel key={concert.id} concertId={concert.id} />
      </main>
    </>
  );
}

interface HeroProps {
  concert: Concert;
  back?: boolean;
  children?: ReactNode;
}

function Hero({ concert, back, children }: HeroProps) {
  const when = formatCountdown(concert.startsAt);
  return (
    <div className={`hero ${back ? 'hero-compact' : ''}`} style={posterStyle(concert.poster)}>
      <PosterArt poster={concert.poster} />
      <div className="hero-inner">
        {back && (
          <a className="back" {...linkTo('/')}>
            All concerts
          </a>
        )}
        {when && <p className="tag">{when}</p>}
        <h1>{concert.name}</h1>
        <Facts concert={concert} />
        {children}
      </div>
    </div>
  );
}

function Facts({ concert }: { concert: Concert }) {
  return (
    <ul className="facts">
      <li>
        <Icon name="calendar" />
        <time dateTime={concert.startsAt}>{formatDate(concert.startsAt)}</time>
      </li>
      <li>
        <Icon name="pin" />
        {concert.venue}
      </li>
    </ul>
  );
}

/** Decorative: the full date is always written next to it. */
function DateBlock({ iso }: { iso: string }) {
  const { month, day } = dateParts(iso);
  return (
    <div className="date-block" aria-hidden="true">
      <span>{month}</span>
      <strong>{day}</strong>
    </div>
  );
}

/** Holds the page's shape while concerts load. */
function LoadingPage() {
  return (
    <div aria-busy="true">
      <p className="visually-hidden" role="status">
        Loading concerts…
      </p>
      <div className="skeleton skeleton-hero" />
      <main>
        <div className="skeleton skeleton-row" />
        <div className="skeleton skeleton-row" />
      </main>
    </div>
  );
}
