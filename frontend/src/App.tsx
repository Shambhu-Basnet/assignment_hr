import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getConcerts } from './api';
import { BookingPanel } from './BookingPanel';
import { formatDate } from './format';

const USERS = [
  { id: 'asha-np', label: 'Asha (Nepal)' },
  { id: 'lucas-br', label: 'Lucas (Brazil)' },
  { id: 'emma-de', label: 'Emma (Germany)' },
];

export function App() {
  const concerts = useQuery({ queryKey: ['concerts'], queryFn: getConcerts });
  const [concertId, setConcertId] = useState<number>();
  const [userId, setUserId] = useState(USERS[0]!.id);
  const concert = concerts.data?.find((c) => c.id === concertId) ?? concerts.data?.[0];

  return (
    <>
      <header className="bar">
        <label>
          Concert
          <select value={concert?.id ?? ''} onChange={(e) => setConcertId(Number(e.target.value))}>
            {concerts.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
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

      <main>
        {concerts.isPending && <p>Loading concerts…</p>}
        {concerts.isError && !concert && (
          <p role="alert" className="notice bad">
            Could not load concerts. <button onClick={() => concerts.refetch()}>Try again</button>
          </p>
        )}
        {concert && (
          <>
            <h1>{concert.name}</h1>
            <p className="meta">
              {concert.venue}
              <br />
              <time dateTime={concert.startsAt}>{formatDate(concert.startsAt)}</time>
            </p>
            {/* The key resets the order when the concert or the user changes. */}
            <BookingPanel key={`${concert.id}:${userId}`} concertId={concert.id} userId={userId} />
          </>
        )}
      </main>
    </>
  );
}
