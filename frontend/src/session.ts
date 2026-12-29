import { QueryClient, useQuery } from '@tanstack/react-query';
import { ApiError, getMe, logout, type User } from './api';

export const queryClient = new QueryClient();

const ME = ['me'];

/** The signed-in user; data is null for a visitor. */
export const useMe = () => useQuery({ queryKey: ME, queryFn: getMe, staleTime: 60_000 });

/** Forgets everything that belonged to the previous user. */
export function setUser(user: User | null) {
  queryClient.setQueryData(ME, user);
  for (const key of ['my-bookings', 'booking', 'admin']) {
    queryClient.removeQueries({ queryKey: [key] });
  }
}

export async function signOut() {
  await logout();
  setUser(null);
}

/** The server no longer accepts our session, so ask again who is signed in. */
export function noticeSignedOut(error: unknown) {
  if (error instanceof ApiError && error.code === 'UNAUTHORIZED') {
    void queryClient.invalidateQueries({ queryKey: ME });
  }
}
