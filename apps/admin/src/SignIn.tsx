import { useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { AuthUser } from '@bb/contracts';
import { Button } from '@bb/ui';
import { ApiError, mfaEnable, mfaSetup, mfaVerify, signIn } from './api';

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

  const input = 'mt-1 w-full h-11 rounded-lg border border-line-strong px-3 bg-surface text-ink';
  return (
    <main className="min-h-screen bg-bg flex items-center justify-center p-6">
      <section className="max-w-md w-full rounded-2xl bg-surface border border-line p-8 space-y-4 shadow-sm">
        <h1 className="flex items-center gap-2 text-2xl font-display">
          <ShieldCheck aria-hidden className="h-6 w-6 text-success" /> Brush and Blush Admin
        </h1>
        {notice && <p className="text-sm text-ink-muted">{notice}</p>}
        {step.kind === 'password' && (
          <form onSubmit={submitPassword} className="space-y-3">
            <label className="block text-sm font-medium">
              Email
              <input className={input} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <label className="block text-sm font-medium">
              Password
              <input className={input} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </label>
            <Button type="submit" disabled={busy} className="w-full">
              Continue
            </Button>
          </form>
        )}
        {step.kind !== 'password' && (
          <form onSubmit={submitCode} className="space-y-3">
            {step.kind === 'enrol' ? (
              <div className="text-sm space-y-2">
                <p>Two-factor sign-in is required for every staff account. Add this account to your authenticator app, then enter the 6-digit code.</p>
                {step.secret && (
                  <p>
                    Setup key: <code className="font-mono bg-surface-2 px-1 rounded break-all">{step.secret}</code>
                  </p>
                )}
                {step.otpauthUrl && (
                  <a className="underline text-primary" href={step.otpauthUrl}>
                    Open in authenticator app
                  </a>
                )}
              </div>
            ) : (
              <p className="text-sm">Enter the 6-digit code from your authenticator app.</p>
            )}
            <label className="block text-sm font-medium">
              Code
              <input className={`${input} tracking-widest font-mono`} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus />
            </label>
            <Button type="submit" disabled={busy || code.length !== 6} className="w-full">
              {step.kind === 'enrol' ? 'Turn on two-factor and sign in' : 'Sign in'}
            </Button>
          </form>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
