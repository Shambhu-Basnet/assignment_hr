import type { ReactNode } from 'react';

export interface Column<T> {
  label: string;
  numeric?: boolean;
  /** For a column of buttons, whose heading is only for screen readers. */
  hideLabel?: boolean;
  cell: (row: T) => ReactNode;
}

interface Props<T> {
  label: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
}

/**
 * A table on wide screens, and a list of labelled values on phones. The roles are
 * spelled out because changing `display` makes browsers drop the table semantics.
 */
export function DataTable<T>({ label, columns, rows, rowKey }: Props<T>) {
  return (
    <table role="table" aria-label={label}>
      <thead role="rowgroup">
        <tr role="row">
          {columns.map((c) => (
            <th key={c.label} role="columnheader" className={c.numeric ? 'num' : undefined}>
              {c.hideLabel ? <span className="visually-hidden">{c.label}</span> : c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((row) => (
          <tr key={rowKey(row)} role="row">
            {columns.map((c) => (
              <td key={c.label} role="cell" className={c.numeric ? 'num' : undefined}>
                {!c.hideLabel && (
                  <span className="cell-label" aria-hidden="true">
                    {c.label}
                  </span>
                )}
                {c.cell(row)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
