import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { login, register, type User } from './api';
import { Dialog } from './Dialog';
import { Field } from './Field';
import { Notice } from './Notice';
import { setUser } from './session';

interface Props {
  creating?: boolean;
  /** Switches between signing in and registering. Left out where accounts are not created. */
  onSwitch?: (creating: boolean) => void;
  onDone?: (user: User) => void;
}

export function AuthForm({ creating = false, onSwitch, onDone }: Props) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const submit = useMutation({
    mutationFn: () => (creating ? register({ name, email, password }) : login({ email, password })),
    onSuccess: (user) => {
      setUser(user);
      onDone?.(user);
    },
  });

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        submit.mutate();
      }}
    >
      {creating && (
        <Field
          label="Name"
          missing="Enter your name."
          required
          autoFocus
          maxLength={80}
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      )}
      <Field
        label="Email"
        missing="Enter your email address."
        type="email"
        required
        autoFocus={!creating}
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <Field
        // The rules differ, so an error from one mode must not carry over to the other.
        key={creating ? 'new' : 'current'}
        label="Password"
        hint={creating ? 'At least 8 characters.' : undefined}
        missing={creating ? 'Choose a password.' : 'Enter your password.'}
        type="password"
        required
        minLength={creating ? 8 : undefined}
        maxLength={200}
        autoComplete={creating ? 'new-password' : 'current-password'}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {submit.isError && (
        <Notice tone="bad" alert>
          {submit.error.message}
        </Notice>
      )}
      <button className="primary large" disabled={submit.isPending} aria-busy={submit.isPending}>
        {submit.isPending ? 'One moment…' : creating ? 'Create account' : 'Sign in'}
      </button>
      {onSwitch && (
        <p className="form-switch">
          {creating ? 'Already have an account?' : 'New here?'}{' '}
          <button
            type="button"
            className="link"
            onClick={() => {
              submit.reset();
              onSwitch(!creating);
            }}
          >
            {creating ? 'Sign in instead' : 'Create an account'}
          </button>
        </p>
      )}
    </form>
  );
}

/** Opens on top of the page, so nothing chosen there is lost. */
export function AuthDialog({ title, onClose }: { title: string; onClose: () => void }) {
  const [creating, setCreating] = useState(false);
  return (
    <Dialog title={creating ? 'Create an account' : title} narrow onClose={onClose}>
      <AuthForm creating={creating} onSwitch={setCreating} onDone={onClose} />
    </Dialog>
  );
}
