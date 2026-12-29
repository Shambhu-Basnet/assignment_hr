import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { login, register, type User } from './api';
import { setUser } from './session';

interface Props {
  /** Admin accounts are not created here. */
  allowRegister?: boolean;
  onDone?: (user: User) => void;
}

export function AuthForm({ allowRegister = true, onDone }: Props) {
  const [creating, setCreating] = useState(false);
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
      className="auth"
      onSubmit={(e) => {
        e.preventDefault();
        submit.mutate();
      }}
    >
      {creating && (
        <label className="field">
          Name
          <input
            required
            maxLength={80}
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}
      <label className="field">
        Email
        <input
          type="email"
          required
          autoFocus
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label className="field">
        {creating ? 'Password (at least 8 characters)' : 'Password'}
        <input
          type="password"
          required
          minLength={creating ? 8 : undefined}
          maxLength={200}
          autoComplete={creating ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {submit.isError && (
        <p role="alert" className="notice bad">
          {submit.error.message}
        </p>
      )}
      <button className="primary" disabled={submit.isPending}>
        {submit.isPending ? 'One moment…' : creating ? 'Create account' : 'Sign in'}
      </button>
      {allowRegister && (
        <p>
          {creating ? 'Already have an account?' : 'New here?'}{' '}
          <button
            type="button"
            className="link"
            onClick={() => {
              submit.reset();
              setCreating(!creating);
            }}
          >
            {creating ? 'Sign in instead' : 'Create an account'}
          </button>
        </p>
      )}
    </form>
  );
}
