import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';
import { Notice } from './Notice';

interface DialogProps {
  title: string;
  narrow?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/** The native dialog gives us focus trapping, Escape and a backdrop. */
export function Dialog({ title, narrow, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={narrow ? 'narrow' : undefined}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault(); // React removes the dialog
        onClose();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children}
      {/* Last in the markup, because the dialog focuses its first control on opening. */}
      <button type="button" className="icon-button close" aria-label="Close" onClick={onClose}>
        <Icon name="close" />
      </button>
    </dialog>
  );
}

interface ConfirmProps {
  title: string;
  action: string;
  pending: boolean;
  error: Error | null;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function ConfirmDialog({
  title,
  action,
  pending,
  error,
  onConfirm,
  onClose,
  children,
}: ConfirmProps) {
  return (
    <Dialog title={title} narrow onClose={onClose}>
      {children}
      {error && (
        <Notice tone="bad" alert>
          {error.message}
        </Notice>
      )}
      <div className="actions">
        <button className="secondary" onClick={onClose}>
          Go back
        </button>
        <button className="danger" disabled={pending} aria-busy={pending} onClick={onConfirm}>
          {pending ? 'Working…' : action}
        </button>
      </div>
    </Dialog>
  );
}
