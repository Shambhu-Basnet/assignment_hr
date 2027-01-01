import type { ReactNode } from 'react';
import type { Concert } from './api';
import { formatCountdown, formatDate } from './format';
import { Icon } from './Icon';
import { linkTo } from './router';

interface HeroProps {
  concert: Concert;
  /** On the concert's own page: smaller, with a way back to the list. */
  back?: boolean;
  children?: ReactNode;
}

export function Hero({ concert, back, children }: HeroProps) {
  const when = formatCountdown(concert.startsAt);
  return (
    <section
      className={`hero ${back ? 'hero-compact' : ''}`}
      aria-label={back ? undefined : 'Next concert'}
    >
      <div className="hero-inner">
        {back && (
          <a className="back" {...linkTo('/')}>
            <Icon name="back" />
            All concerts
          </a>
        )}
        {when && <p className="tag">{when}</p>}
        <h1>{concert.name}</h1>
        <Facts concert={concert} />
        {children}
      </div>
    </section>
  );
}

export function Facts({ concert }: { concert: Pick<Concert, 'startsAt' | 'venue'> }) {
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
