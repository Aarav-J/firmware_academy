import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) as string | undefined;

export const supabaseConfigured = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url!, anonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export type AuthState = {
  configured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  error: string | null;
};

export function displayName(user: User | null): string {
  if (!user) return 'Guest';
  const meta = user.user_metadata ?? {};
  return String(meta.full_name ?? meta.name ?? meta.user_name ?? user.email ?? 'Learner');
}

export function avatarUrl(user: User | null): string | undefined {
  if (!user) return undefined;
  const meta = user.user_metadata ?? {};
  const value = meta.avatar_url ?? meta.picture;
  return typeof value === 'string' ? value : undefined;
}

export const AUTH_RETURN_HASH_KEY = 'firmware-academy:auth-return-hash';

export async function signInWithProvider(provider: 'github' | 'google') {
  if (!supabase) throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.');
  try {
    const hash = window.location.hash && window.location.hash !== '#' ? window.location.hash : '#/course';
    sessionStorage.setItem(AUTH_RETURN_HASH_KEY, hash);
  } catch { /* If sessionStorage is blocked, auth still works and lands on the course. */ }
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    // Redirect to the clean app URL, not the hash route. Supabase returns ?code=...
    // and the app restores the stored hash after the session is established.
    options: { redirectTo: window.location.origin + window.location.pathname },
  });
  if (error) throw error;
}

export async function signOut() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
