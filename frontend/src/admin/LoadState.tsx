interface Props {
  query: {
    isPending: boolean;
    isError: boolean;
    data: unknown;
    error: Error | null;
    refetch: () => unknown;
  };
}

/** Loading and error messages for a query; nothing once it has worked. */
export function LoadState({ query }: Props) {
  if (query.isPending) return <p className="muted">Loading…</p>;
  if (!query.isError) return null;
  return (
    <p role="alert" className="notice bad">
      {query.data ? 'Could not refresh. These numbers may be out of date.' : query.error?.message}{' '}
      <button onClick={() => query.refetch()}>Try again</button>
    </p>
  );
}
