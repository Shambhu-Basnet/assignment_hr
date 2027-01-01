import { Notice } from './Notice';

interface Props {
  query: {
    isPending: boolean;
    isError: boolean;
    data: unknown;
    error: Error | null;
    refetch: () => unknown;
  };
  /** How many placeholder blocks roughly match the content. */
  rows?: number;
}

/** Loading and error messages for a query; nothing once it has worked. */
export function LoadState({ query, rows = 1 }: Props) {
  if (query.isPending) return <Skeleton rows={rows} />;
  if (!query.isError) return null;
  return (
    <Notice tone="bad" alert onRetry={query.refetch}>
      {query.data ? 'Could not refresh. What you see may be out of date.' : query.error?.message}
    </Notice>
  );
}

/** Holds the page's shape while content loads. */
export function Skeleton({ rows = 1 }: { rows?: number }) {
  return (
    <div className="skeletons" aria-busy="true">
      <p className="visually-hidden" role="status">
        Loading…
      </p>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" />
      ))}
    </div>
  );
}
