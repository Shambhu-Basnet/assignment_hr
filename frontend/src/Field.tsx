import { useId, useState, type InputHTMLAttributes, type InvalidEvent } from 'react';

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** For grids where a column heading already shows the label. */
  hideLabel?: boolean;
  hint?: string;
  /** Shown when a required field is empty. */
  missing?: string;
}

/**
 * A labelled input. The rules are the browser's own (required, type, min…), but the
 * message appears under the field and stays until the value is fixed.
 */
export function Field({ label, hideLabel, hint, missing, type, onChange, ...input }: Props) {
  const id = useId();
  const [error, setError] = useState('');
  const [revealed, setRevealed] = useState(false);

  function showError(e: InvalidEvent<HTMLInputElement>) {
    e.preventDefault(); // replaces the browser's bubble
    const el = e.currentTarget;
    setError((el.validity.valueMissing && missing) || el.validationMessage);
    if (el.form?.querySelector('input:invalid') === el) el.focus();
  }

  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : undefined}>
        {label}
      </label>
      <div className="control">
        <input
          {...input}
          id={id}
          type={revealed ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-note` : undefined}
          onInvalid={showError}
          onChange={(e) => {
            if (error && e.currentTarget.validity.valid) setError('');
            onChange?.(e);
          }}
        />
        {type === 'password' && (
          <button
            type="button"
            className="reveal"
            aria-label={revealed ? 'Hide password' : 'Show password'}
            onClick={() => setRevealed(!revealed)}
          >
            {revealed ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
      {(error || hint) && (
        <p id={`${id}-note`} className={error ? 'field-error' : 'field-hint'}>
          {error || hint}
        </p>
      )}
    </div>
  );
}
