'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { signUpWithEmail } from './actions';

export default function SignUpPage() {
  const [state, formAction, isPending] = useActionState(signUpWithEmail, null);

  return (
    <main className="fixed inset-0 z-[60] flex min-h-screen items-center justify-center overflow-y-auto bg-[#09111f] px-5 py-10 text-white">
      <form action={formAction} className="w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.06] p-7 shadow-2xl">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-xl font-extrabold shadow-lg">
            A
          </div>
          <div className="text-xl font-extrabold tracking-tight">AfriLead</div>
          <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">
            Cockpit commercial
          </p>
          <h1 className="mt-4 text-2xl font-bold">Créer votre compte</h1>
          <p className="mt-2 text-sm text-slate-400">Commencez avec votre e-mail et votre mot de passe.</p>
        </div>

        <label className="mb-4 block text-sm font-semibold" htmlFor="name">
          Nom
          <input id="name" name="name" type="text" required autoComplete="name"
            className="mt-2 block w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 outline-none focus:border-cyan-400" />
        </label>

        <label className="mb-4 block text-sm font-semibold" htmlFor="email">
          E-mail
          <input id="email" name="email" type="email" required autoComplete="email"
            className="mt-2 block w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 outline-none focus:border-cyan-400" />
        </label>

        <label className="mb-5 block text-sm font-semibold" htmlFor="password">
          Mot de passe
          <input id="password" name="password" type="password" required minLength={8} autoComplete="new-password"
            className="mt-2 block w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 outline-none focus:border-cyan-400" />
        </label>

        {state?.error ? <p className="mb-4 rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300">{state.error}</p> : null}

        <button type="submit" disabled={isPending}
          className="w-full rounded-xl bg-cyan-500 px-4 py-3 font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-60">
          {isPending ? 'Création…' : 'Créer mon compte'}
        </button>

        <p className="mt-5 text-center text-sm text-slate-400">
          Déjà inscrit ? <Link className="text-cyan-300 hover:underline" href="/auth/sign-in">Se connecter</Link>
        </p>
      </form>
    </main>
  );
}
