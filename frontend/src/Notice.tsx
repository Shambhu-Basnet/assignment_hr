import type { ReactNode } from 'react';
import { Icon } from './Icon';

interface Props {
  tone?: 'info' | 'good' | 'warn' | 'bad';
  /** Announce it at once. Leave off inside a live region, or it is read twice. */
  alert?: boolean;
  onRetry?: () => unknown;
  children: ReactNode;
}

export function Notice({ tone = 'info', alert, onRetry, children }: Props) {
  return (
    <div className={`notice ${tone}`} role={alert ? 'alert' : undefined}>
      <Icon name={tone === 'good' ? 'check' : 'alert'} />
      <div>{children}</div>
      {onRetry && (
        <button type="button" className="secondary small" onClick={() => void onRetry()}>
          Try again
        </button>
      )}
    </div>
  );
}
