'use client';

import { useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { authClient } from '@/lib/auth/client';
import { trackClientEvent } from '@/lib/analytics/client';

/**
 * Bouton de connexion / inscription via Google (Neon Auth, Better Auth social).
 * Le fournisseur Google doit être activé sur la branche Neon Auth.
 */
export default function GoogleAuthButton({
  label = 'Continuer avec Google',
  callbackURL,
}: {
  label?: string;
  callbackURL?: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function handleClick() {
    if (pending) return;
    setPending(true);
    setError('');
    trackClientEvent('oauth_google_clicked', {
      mode: label.toLowerCase().includes('inscrire') ? 'signup' : 'signin',
    });
    try {
      const result = await authClient.signIn.social({
        provider: 'google',
        callbackURL: callbackURL ?? `${window.location.origin}/auth/callback`,
      });
      const authError = result?.error;
      if (authError) {
        setError(authError.message || 'Connexion Google impossible pour le moment.');
        setPending(false);
      }
      // En cas de succès, le client redirige automatiquement vers Google.
    } catch {
      setError('Connexion Google impossible pour le moment.');
      setPending(false);
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleClick}
        disabled={pending}
        className="flex w-full items-center justify-center gap-3 rounded-xl border border-white/15 bg-white px-4 py-3 text-sm font-semibold text-slate-800 shadow-[0_10px_24px_-14px_rgba(0,0,0,0.6)] transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.88-3c-1.08.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A12 12 0 0 0 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.27 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.37-2.28V6.63H1.29a12 12 0 0 0 0 10.74l3.98-3.09Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.63l3.98 3.09C6.22 6.87 8.87 4.76 12 4.76Z"
            />
          </svg>
        )}
        {pending ? 'Redirection vers Google…' : label}
      </button>

      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-3.5 py-3 text-sm text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : null}
    </div>
  );
}
