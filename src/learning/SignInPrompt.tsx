import { useEffect, useRef, useState } from 'react';
import { GithubLogo, GoogleLogo, X } from '@phosphor-icons/react';
import { AUTH_RETURN_HASH_KEY, signInWithProvider, supabaseConfigured } from './auth';
import './sign-in-prompt.css';

type Props = {
  destination: string;
  onClose: () => void;
  onPreview?: () => void;
};

/** The route stays in the address bar so OAuth and a reload preserve intent. */
export function SignInPrompt({ destination, onClose, onPreview }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState<'github' | 'google' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); previousFocus?.focus(); };
  }, []);

  async function signIn(provider: 'github' | 'google') {
    setBusy(provider);
    setError(null);
    try {
      // The helper records the current URL too. Keeping it at the intended route
      // ensures the same destination even when sessionStorage is unavailable.
      try { sessionStorage.setItem(AUTH_RETURN_HASH_KEY, destination); } catch { /* OAuth can still proceed. */ }
      await signInWithProvider(provider);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not sign in. Please try again.');
    } finally { setBusy(null); }
  }

  return <dialog ref={dialog} className="academy-sign-in-prompt" aria-labelledby="sign-in-title" aria-describedby="sign-in-description" onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="academy-sign-in-body">
      <button className="icon-button academy-sign-in-close" aria-label="Close sign-in prompt" onClick={onClose}><X size={18} /></button>
      <h2 id="sign-in-title">Sign in to start building</h2>
      <p id="sign-in-description">Create an account or sign in to start lessons, build projects, and use the simulator. Keep your progress with your account.</p>
      <div className="academy-sign-in-providers">
        <button className="primary-button" disabled={!!busy || !supabaseConfigured} onClick={() => signIn('github')}><GithubLogo size={19} />{busy === 'github' ? 'Connecting to GitHub…' : 'Continue with GitHub'}</button>
        <button className="secondary-button" disabled={!!busy || !supabaseConfigured} onClick={() => signIn('google')}><GoogleLogo size={19} />{busy === 'google' ? 'Connecting to Google…' : 'Continue with Google'}</button>
      </div>
      {!supabaseConfigured && <p role="status">Sign-in is not configured on this instance. You can still browse the course{onPreview ? ' or preview this lesson' : ''}.</p>}
      {error && <p className="academy-auth-error" role="alert">{error}</p>}
      {onPreview && <div className="academy-sign-in-preview"><button className="text-button" onClick={onPreview}>Preview without an account</button><small>Read-only · no code submission or XP</small></div>}
      <a className="academy-back-link" href="#/course" onClick={onClose}>Browse the course outline</a>
    </div>
  </dialog>;
}
