import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { getConcerts, type Concert } from './api';
import { BookingPanel } from './BookingPanel';
import { formatDate, formatUsd } from './format';
import { PosterArt, posterStyle } from './PosterArt';
import { linkTo, usePath } from './router';

// Buyers never download the admin code.
const AdminApp = lazy(() => import('./admin/AdminApp'));

const USERS = [
  { id: 'asha-np', label: 'Asha (Nepal)' },
  { id: 'lucas-br', label: 'Lucas (Brazil)' },
  { id: 'emma-de', label: 'Emma (Germany)' },
];

export function App() {
  const path = usePath();
  if (/^\/admin(\/|$)/.test(path)) {
    return (
      <Suspense fallback={<main>Loading…</main>}>
        <AdminApp path={path} />
      </Suspense>
    );
  }
  return <Shop path={path} />;
}

function Shop({ path }: { path: string }) {
  const concerts = useQuery({ queryKey: ['concerts'], queryFn: getConcerts });
  const [userId, setUserId] = useState(USERS[0]!.id);
  const concertId = Number(/^\/concerts\/(\d+)\/?$/.exec(path)?.[1]);
  const concert = concerts.data?.find((c) => c.id === concertId);

  return (
    <>
      <header className="bar">
        <a className="brand" {...linkTo('/')}>
          Concert Tickets
        </a>
        <label>
          Booking as
          <select value={userId} onChange={(e) => setUserId(e.target.value)}>
            {USERS.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </select>
        </label>
      </header>

      {concerts.isPending && <main>Loading concerts…</main>}
      {concerts.isError && !concerts.data && (
        <main>
          <p role="alert" className="notice bad">
            Could not load concerts. <button onClick={() => concerts.refetch()}>Try again</button>
          </p>
        </main>
      )}
      {concerts.data &&
        (concert ? (
          <ConcertPage concert={concert} userId={userId} />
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

function ConcertList({ concerts }: { concerts: Concert[] }) {
  return (
    <main>
      <h1>Upcoming concerts</h1>
      {concerts.length === 0 && <p className="lead">Nothing is on sale yet. Check back soon.</p>}
      <ul className="posters">
        {concerts.map((c) => (
          <li key={c.id}>
            <a className="poster-card" style={posterStyle(c.id)} {...linkTo(`/concerts/${c.id}`)}>
              <div className="poster">
                <PosterArt concertId={c.id} />
                <h2>{c.name}</h2>
              </div>
              <div className="stub">
                <div>
                  <p>{c.venue}</p>
                  <time className="muted" dateTime={c.startsAt}>
                    {formatDate(c.startsAt)}
                  </time>
                </div>
                <p className={c.fromCents === null ? 'scarce' : 'price'}>
                  {c.fromCents === null ? 'Sold out' : `From ${formatUsd(c.fromCents)}`}
                </p>
              </div>
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}

function ConcertPage({ concert, userId }: { concert: Concert; userId: string }) {
  return (
    <>
      <div className="hero" style={posterStyle(concert.id)}>
        <div className="hero-inner">
          <a {...linkTo('/')}>All concerts</a>
          <h1>{concert.name}</h1>
          <p>
            {concert.venue}
            <br />
            <time dateTime={concert.startsAt}>{formatDate(concert.startsAt)}</time>
          </p>
        </div>
        <PosterArt concertId={concert.id} />
      </div>
      <main>
        {/* The key resets the order when the concert or the user changes. */}
        <BookingPanel key={`${concert.id}:${userId}`} concertId={concert.id} userId={userId} />
      </main>
    </>
  );
}
