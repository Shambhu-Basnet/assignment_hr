import { useEffect, useRef, type ReactNode } from 'react';

/** The native dialog gives us focus trapping, Escape and a backdrop. */
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault(); // React removes the dialog
        onClose();
      }}
    >
      <h2>{title}</h2>
      {children}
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
    <Dialog title={title} onClose={onClose}>
      {children}
      {error && (
        <p role="alert" className="notice bad">
          {error.message}
        </p>
      )}
      <div className="actions">
        <button className="secondary" onClick={onClose}>
          Go back
        </button>
        <button className="danger" disabled={pending} onClick={onConfirm}>
          {pending ? 'Working…' : action}
        </button>
      </div>
    </Dialog>
  );
}
