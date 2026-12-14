import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, Lock, Mail, ShieldCheck, Smartphone } from 'lucide-react';
import type { AuthUser } from '@bb/contracts';
import { Button, cn } from '@bb/ui';
import { ApiError, mfaEnable, mfaSetup, mfaVerify, signIn } from './api';
import { Notice, TextField, Wordmark } from './ui/kit';

type Step = { kind: 'password' } | { kind: 'verify'; mfaToken: string } | { kind: 'enrol'; mfaToken: string; secret: string | null; otpauthUrl: string | null };

/**
 * ADM-11: staff sign-in always finishes with TOTP; first sign-in enrols an authenticator app. The password step
 * never sets cookies for staff; the API returns an `mfaToken` for the second step.
 */
export function SignIn({ onSignedIn, notice }: { onSignedIn: (u: AuthUser) => void; notice?: string | null }) {
  const [step, setStep] = useState<Step>({ kind: 'password' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await signIn(email, password);
      if (r.status === 'signed_in') {
        if (r.user.role === 'customer') throw new ApiError(403, 'forbidden', 'This console is for staff only.');
        onSignedIn(r.user);
      } else if (r.status === 'mfa_required') setStep({ kind: 'verify', mfaToken: r.mfaToken });
      else {
        const setup = await mfaSetup(r.mfaToken);
        setStep({ kind: 'enrol', mfaToken: r.mfaToken, secret: setup.secret, otpauthUrl: setup.otpauthUrl });
      }
    });
  };

  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    if (step.kind === 'password') return;
    void run(async () => {
      const r = step.kind === 'verify' ? await mfaVerify(step.mfaToken, code) : await mfaEnable(step.mfaToken, code);
      if (r.status !== 'signed_in') throw new ApiError(400, 'mfa_invalid_code', 'That code did not work. Try the newest one.');
      onSignedIn(r.user);
    });
  };

  const stepIndex = step.kind === 'password' ? 0 : 1;
  const heading = step.kind === 'password' ? 'Sign in' : step.kind === 'enrol' ? 'Set up two-factor' : 'Enter your code';
  const lede =
    step.kind === 'password' ? 'Use your staff email and password.' : step.kind === 'enrol' ? 'Required once for every staff account.' : 'Open your authenticator app for the 6-digit code.';

  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Brand panel */}
      <aside data-surface="dusk" className="relative hidden overflow-hidden bg-dusk bg-dusk-glow text-on-dusk lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        <Ornament />
        <div className="relative flex items-baseline gap-3">
          <Wordmark tone="inverse" className="text-[1.625rem]" />
          <span className="text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-gold-on-dusk">Admin</span>
        </div>
        <div className="relative max-w-md">
          <p className="flex items-center gap-3 text-eyebrow uppercase text-gold-on-dusk">
            <span aria-hidden className="h-px w-8 bg-gold-on-dusk/70" />
            The studio console
          </p>
          <p className="mt-5 text-balance font-display text-[2.75rem] font-light leading-[1.08] tracking-[-0.025em] text-on-dusk xl:text-[3.25rem]">
            Every design, <em className="font-light italic text-gold-on-dusk">checked</em> by people.
          </p>
          <p className="mt-5 max-w-sm text-body text-on-dusk-muted">Review new outlines, moderate uploads and look after orders, all in one calm place.</p>
        </div>
        <ul className="relative space-y-2.5 text-small text-on-dusk-muted">
          <li className="flex items-center gap-2.5">
            <ShieldCheck aria-hidden className="h-4 w-4 text-gold-on-dusk" /> Two-factor sign-in for every staff account
          </li>
          <li className="flex items-center gap-2.5">
            <Lock aria-hidden className="h-4 w-4 text-gold-on-dusk" /> Every decision is written to the audit log
          </li>
        </ul>
      </aside>

      {/* Form */}
      <main className="flex flex-col bg-bg bg-ivory-glow px-6 py-10 sm:px-10">
        <div className="lg:hidden">
          <Wordmark className="text-[1.5rem]" />
        </div>
        <div className="mx-auto flex w-full max-w-narrow flex-1 flex-col justify-center py-10">
          <ol aria-label="Sign-in steps" className="mb-8 flex items-center gap-3 text-micro font-medium">
            {['Password', 'Authenticator code'].map((label, i) => (
              <li key={label} className="flex items-center gap-3">
                {i > 0 && <span aria-hidden className="h-px w-8 bg-line-strong/50" />}
                <span aria-current={i === stepIndex ? 'step' : undefined} className={cn('flex items-center gap-2', i <= stepIndex ? 'text-ink' : 'text-ink-muted')}>
                  <span
                    aria-hidden
                    className={cn('flex h-6 w-6 items-center justify-center rounded-full font-display text-small', i < stepIndex ? 'bg-ink text-bg' : i === stepIndex ? 'bg-primary text-primary-ink' : 'border border-line-strong/60 text-ink-muted')}
                  >
                    {i + 1}
                  </span>
                  {label}
                </span>
              </li>
            ))}
          </ol>

          <h1 className="font-display text-h1 font-normal text-ink">{heading}</h1>
          <p className="mt-2 text-body text-ink-muted">{lede}</p>
          {notice && (
            <Notice tone="warning" className="mt-6">
              {notice}
            </Notice>
          )}

          <div className="mt-8 rounded-card border border-line/80 bg-surface p-6 shadow-e2 sm:p-7">
            {step.kind === 'password' && (
              <form onSubmit={submitPassword} className="space-y-5">
                <TextField label="Email" prefix={<Mail />} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required inputClassName="min-h-[46px] text-body" />
                <TextField label="Password" prefix={<KeyRound />} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required inputClassName="min-h-[46px] text-body" />
                <Button type="submit" disabled={busy} loading={busy} fullWidth trailingIcon={<ArrowRight />}>
                  Continue
                </Button>
              </form>
            )}
            {step.kind !== 'password' && (
              <form onSubmit={submitCode} className="space-y-5">
                {step.kind === 'enrol' ? (
                  <div className="space-y-4 text-small text-ink">
                    <p className="flex gap-3">
                      <Smartphone aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      Two-factor sign-in is required for every staff account. Add this account to your authenticator app, then enter the 6-digit code.
                    </p>
                    {step.secret && (
                      <div className="rounded-field bg-surface-2 px-4 py-3">
                        <p className="text-eyebrow uppercase text-ink-muted">Setup key</p>
                        <code className="mt-1 block break-all font-mono text-small tracking-wider text-ink">{step.secret}</code>
                      </div>
                    )}
                    {step.otpauthUrl && (
                      <a className="inline-flex text-small font-medium text-primary underline decoration-primary/35 underline-offset-4 hover:decoration-primary" href={step.otpauthUrl}>
                        Open in authenticator app
                      </a>
                    )}
                  </div>
                ) : (
                  <p className="flex gap-3 text-small text-ink">
                    <Smartphone aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    Enter the 6-digit code from your authenticator app.
                  </p>
                )}
                <TextField
                  label="Code"
                  inputClassName="min-h-[52px] text-center font-mono text-[1.375rem] tracking-[0.5em]"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  required
                  autoFocus
                />
                <Button type="submit" disabled={busy || code.length !== 6} loading={busy} fullWidth>
                  {step.kind === 'enrol' ? 'Turn on two-factor and sign in' : 'Sign in'}
                </Button>
              </form>
            )}
            {error && (
              <p role="alert" className="mt-4 text-small font-medium text-danger">
                {error}
              </p>
            )}
          </div>
          <p className="mt-6 text-center text-micro text-ink-muted">Staff only. This console is never shown to shoppers.</p>
        </div>
      </main>
    </div>
  );
}

/** Thin gold rings, drawn once, behind the brand panel copy. Decorative. */
function Ornament() {
  return (
    <svg aria-hidden className="pointer-events-none absolute -right-40 -top-40 h-[34rem] w-[34rem] text-gold-on-dusk opacity-[0.14]" viewBox="0 0 400 400" fill="none">
      {[190, 150, 110, 70].map((r) => (
        <circle key={r} cx="200" cy="200" r={r} stroke="currentColor" strokeWidth="0.75" />
      ))}
    </svg>
  );
}
