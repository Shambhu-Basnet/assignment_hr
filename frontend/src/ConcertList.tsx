import { useState } from 'react';
import type { Concert } from './api';
import { EmptyState } from './EmptyState';
import { Field } from './Field';
import { dateParts, formatUsd } from './format';
import { Facts, Hero } from './Hero';
import { linkTo, useTitle } from './router';

/** Shorter lists are quicker to scan than to search. */
const SEARCH_FROM = 6;

const isUpcoming = (c: Concert) => Date.parse(c.startsAt) > Date.now();

/** The next concert people can still buy tickets for, or simply the next one. */
function pickFeatured(concerts: Concert[]): Concert | undefined {
  const upcoming = concerts.filter(isUpcoming);
  return upcoming.find((c) => c.fromCents !== null) ?? upcoming[0] ?? concerts[0];
}

export function ConcertList({ concerts }: { concerts: Concert[] }) {
  useTitle('Upcoming concerts');
  const [search, setSearch] = useState('');
  const featured = pickFeatured(concerts);
  if (!featured) {
    return (
      <div className="page">
        <h1>Concerts</h1>
        <EmptyState icon="music" title="Nothing is on sale yet. Check back soon." />
      </div>
    );
  }

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = concerts.filter((c) => {
    const text = `${c.name} ${c.venue}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const upcoming = found.filter(isUpcoming);
  const past = found.filter((c) => !isUpcoming(c));

  return (
    <>
      <Hero concert={featured}>
        <a className="primary hero-cta" {...linkTo(`/concerts/${featured.id}`)}>
          {featured.fromCents === null
            ? 'Sold out: see details'
            : `Get tickets from ${formatUsd(featured.fromCents)}`}
        </a>
      </Hero>
      <div className="page">
        <div className="heading">
          <h2>Upcoming concerts</h2>
          {concerts.length >= SEARCH_FROM && (
            <Field
              label="Search concerts"
              hideLabel
              type="search"
              placeholder="Search by name or venue"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
        </div>
        {upcoming.length > 0 ? (
          <Events concerts={upcoming} />
        ) : words.length > 0 ? (
          <EmptyState icon="music" title={`No upcoming concerts match “${search.trim()}”.`}>
            <button className="secondary" onClick={() => setSearch('')}>
              Clear search
            </button>
          </EmptyState>
        ) : (
          <EmptyState icon="music" title="No upcoming concerts right now. Check back soon." />
        )}
        {past.length > 0 && (
          <section>
            <h2>Past concerts</h2>
            <Events concerts={past} past />
          </section>
        )}
      </div>
    </>
  );
}

function Events({ concerts, past }: { concerts: Concert[]; past?: boolean }) {
  return (
    <ul className="events">
      {concerts.map((c) => (
        <li key={c.id}>
          <a className="event" {...linkTo(`/concerts/${c.id}`)}>
            <DateBlock iso={c.startsAt} />
            <div className="event-info">
              <h3>{c.name}</h3>
              <Facts concert={c} />
            </div>
            <div className="event-buy">
              {past ? (
                <span className="badge">Ended</span>
              ) : c.fromCents === null ? (
                <span className="badge bad">Sold out</span>
              ) : (
                <>
                  <p>
                    <span className="muted">From</span> <strong>{formatUsd(c.fromCents)}</strong>
                  </p>
                  <span className="primary">Get tickets</span>
                </>
              )}
            </div>
          </a>
        </li>
      ))}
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
