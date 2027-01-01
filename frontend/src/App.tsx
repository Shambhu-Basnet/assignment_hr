import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import { getConcerts, type Concert } from './api';
import { BookingPanel } from './BookingPanel';
import { ConcertList } from './ConcertList';
import { EmptyState } from './EmptyState';
import { Hero } from './Hero';
import { LoadState, Skeleton } from './LoadState';
import { MyBookings } from './MyBookings';
import { linkTo, usePath, useTitle } from './router';
import { ShopHeader } from './ShopHeader';
import { Toaster } from './toast';

// Buyers never download the admin code.
const AdminApp = lazy(() => import('./admin/AdminApp'));

export function App() {
  const path = usePath();
  useFocusOnNavigation(path);
  return (
    <>
      <Page path={path} />
      <Toaster />
    </>
  );
}

function Page({ path }: { path: string }) {
  if (/^\/admin(\/|$)/.test(path)) {
    return (
      <Suspense
        fallback={
          <main className="page">
            <Skeleton rows={3} />
          </main>
        }
      >
        <AdminApp path={path} />
      </Suspense>
    );
  }
  return (
    <>
      <ShopHeader />
      <main id="main" tabIndex={-1}>
        {path === '/bookings' ? <MyBookings /> : <Shop path={path} />}
      </main>
    </>
  );
}

/** As a page load would, moves keyboard and screen reader users to the new content. */
function useFocusOnNavigation(path: string) {
  const previous = useRef(path);
  useEffect(() => {
    if (previous.current === path) return;
    previous.current = path;
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [path]);
}

function Shop({ path }: { path: string }) {
  const concerts = useQuery({ queryKey: ['concerts'], queryFn: getConcerts });
  const concertId = /^\/concerts\/([^/]+)\/?$/.exec(path)?.[1];
  const concert = concerts.data?.find((c) => c.id === concertId);

  if (!concerts.data) {
    return (
      <Container>
        <LoadState query={concerts} rows={4} />
      </Container>
    );
  }
  if (concert) return <ConcertPage concert={concert} />;
  if (path === '/') return <ConcertList concerts={concerts.data} />;
  return <NotFound />;
}

function ConcertPage({ concert }: { concert: Concert }) {
  useTitle(concert.name);
  return (
    <>
      <Hero concert={concert} back />
      <Container>
        {/* The key resets the order when the concert changes. */}
        <BookingPanel key={concert.id} concertId={concert.id} />
      </Container>
    </>
  );
}

function NotFound() {
  useTitle('Page not found');
  return (
    <Container>
      <h1>Page not found</h1>
      <EmptyState icon="ticket" title="This concert may have been removed.">
        <a className="primary" {...linkTo('/')}>
          See all concerts
        </a>
      </EmptyState>
    </Container>
  );
}

const Container = ({ children }: { children: ReactNode }) => <div className="page">{children}</div>;
