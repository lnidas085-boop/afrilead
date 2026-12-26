'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowRight, Loader2, Lock, Mail, User } from 'lucide-react';
import AuthLayout from '@/components/auth/AuthLayout';
import AuthInput from '@/components/auth/AuthInput';
import GoogleAuthButton from '@/components/auth/GoogleAuthButton';
import { signUpWithEmail } from './actions';

export default function SignUpPage() {
  const [state, formAction, isPending] = useActionState(signUpWithEmail, null);

  return (
    <AuthLayout>
      <div className="rounded-3xl border border-white/10 bg-ink-900/70 p-7 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.85)] backdrop-blur-xl sm:p-8">
        <div className="mb-7">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-brand-300">Essai gratuit 7 jours</p>
          <h1 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-white sm:text-[1.7rem]">
            Créez votre compte AfriLead
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Quelques secondes suffisent pour lancer votre première campagne de prospection assistée par IA.
          </p>
        </div>

        <GoogleAuthButton label="S'inscrire avec Google" />

        <div className="my-6 flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-white/10" />
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">ou par e-mail</span>
          <span className="h-px flex-1 bg-white/10" />
        </div>

        <form action={formAction} className="space-y-4">
          <AuthInput
            id="name"
            name="name"
            type="text"
            label="Nom"
            icon={User}
            placeholder="Votre nom complet"
            required
            autoComplete="name"
            autoFocus
          />

          <AuthInput
            id="email"
            name="email"
            type="email"
            label="E-mail"
            icon={Mail}
            placeholder="vous@entreprise.com"
            required
            autoComplete="email"
          />

          <AuthInput
            id="password"
            name="password"
            type="password"
            label="Mot de passe"
            icon={Lock}
            placeholder="8 caractères minimum"
            required
            minLength={8}
            autoComplete="new-password"
          />

          {state?.error ? (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-3.5 py-3 text-sm text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {state.error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={isPending}
            className="group flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500 px-4 py-3 text-sm font-bold text-white shadow-[0_14px_30px_-12px_rgba(139,92,246,0.9)] transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Création du compte…
              </>
            ) : (
              <>
                Créer mon compte
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </>
            )}
          </button>
        </form>

        <div className="my-6 flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-white/10" />
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Déjà membre ?</span>
          <span className="h-px flex-1 bg-white/10" />
        </div>

        <Link
          href="/auth/sign-in"
          className="flex w-full items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm font-semibold text-slate-200 transition-colors hover:border-white/20 hover:bg-white/[0.07] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        >
          Se connecter
        </Link>
      </div>

      <p className="mt-6 text-center text-xs leading-relaxed text-slate-500">
        En créant un compte, vous acceptez les conditions d&apos;utilisation d&apos;AfriLead.
      </p>
    </AuthLayout>
  );
}
