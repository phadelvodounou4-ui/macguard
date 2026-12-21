import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Eye, EyeOff, Info, KeyRound, Lock, Router, Server, Shield, User, Wifi } from 'lucide-react';

/** Nettoie l'adresse saisie : ajoute http:// si besoin, retire le / final. */
export function normalizeServerUrl(raw: string): string {
  let value = String(raw || '').trim();
  if (!value) return '';
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  return value.replace(/\/+$/, '');
}

function validateServerUrl(
  raw: string,
  standalone: boolean,
): { ok: boolean; url: string; message: string; warning: string } {
  const value = normalizeServerUrl(raw);
  const example = standalone ? 'http://192.168.100.1' : 'http://192.168.100.9:8080';
  const emptyMessage = standalone
    ? "Indiquez l'adresse de la box (le routeur) sur votre réseau Wi-Fi."
    : "Indiquez l'adresse du serveur MacGuard (le PC sur lequel MacGuard est lancé).";
  if (!value) {
    return { ok: false, url: '', message: emptyMessage, warning: '' };
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, url: value, message: "L'adresse doit commencer par http:// ou https://.", warning: "L'adresse doit commencer par http:// ou https://." };
    }
    if (!parsed.hostname) {
      return { ok: false, url: '', message: `Adresse invalide. Exemple : ${example}`, warning: `Adresse invalide. Exemple : ${example}` };
    }
  } catch {
    return { ok: false, url: value, message: `Adresse invalide. Exemple : ${example}`, warning: `Adresse invalide. Exemple : ${example}` };
  }
  return { ok: true, url: value, message: '', warning: '' };
}

const SINGLE_ADMIN_MSG = "La box n'accepte qu'une seule connexion administrateur à la fois : si vous êtes connecté ailleurs (navigateur/PC), déconnectez-vous d'abord.";

export function LoginScreen({
  onLogin,
  notice,
  serverUrl = '',
  routerUsername = '',
  routerPassword = '',
  rememberPassword = false,
  standalone = false,
}: {
  onLogin: (
    password: string,
    serverUrl: string,
    username?: string,
    rememberPassword?: boolean,
  ) => Promise<void>;
  notice?: string;
  serverUrl?: string;
  routerUsername?: string;
  routerPassword?: string;
  rememberPassword?: boolean;
  standalone?: boolean;
}) {
  const [server, setServer] = useState(serverUrl);
  const [username, setUsername] = useState(routerUsername);
  const [password, setPassword] = useState(routerPassword);
  const [remember, setRemember] = useState(rememberPassword);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editAddress, setEditAddress] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [rememberInfoOpen, setRememberInfoOpen] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);

  const serverRef = useRef<HTMLInputElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setServer(serverUrl); }, [serverUrl]);
  useEffect(() => { setUsername(routerUsername); }, [routerUsername]);
  useEffect(() => { setPassword(routerPassword); }, [routerPassword]);
  useEffect(() => { setRemember(rememberPassword); }, [rememberPassword]);

  const fail = (msg: string, focus?: 'server' | 'username' | 'password') => {
    setError(msg);
    setShakeKey((k) => k + 1);
    window.setTimeout(() => {
      if (focus === 'server') serverRef.current?.focus();
      else if (focus === 'username') usernameRef.current?.focus();
      else passwordRef.current?.focus();
    }, 0);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;

    let target = '';
    if (standalone) {
      const check = validateServerUrl(server, true);
      if (!server.trim()) {
        fail(check.message, 'server');
        setEditAddress(true);
        return;
      }
      target = check.url || normalizeServerUrl(server);
      if (check.url) setServer(check.url);

      if (!username.trim()) {
        fail("Saisissez l'identifiant administrateur de la box.", 'username');
        return;
      }
    }

    if (!password.trim()) {
      fail(standalone ? "Saisissez le mot de passe administrateur de la box." : "Saisissez le mot de passe de l'interface.", 'password');
      return;
    }

    setError('');
    setBusy(true);
    try {
      await onLogin(password, target, standalone ? username.trim() : undefined, standalone ? remember : undefined);
      if (!remember) setPassword('');
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : 'Connexion impossible.';
      const lower = msg.toLowerCase();
      fail(msg, lower.includes('adresse') || lower.includes('joindre') || lower.includes('url') ? 'server' : 'password');
      if (lower.includes('adresse') || lower.includes('joindre') || lower.includes('url')) setEditAddress(true);
    } finally {
      setBusy(false);
    }
  };

  const addressDisplay = server || 'http://192.168.100.1';

  return (
    <div
      className="min-h-[100dvh] bg-[var(--mg-surface-subtle)] text-[var(--mg-ink)] flex flex-col overflow-hidden"
      style={{
        
        paddingTop: 'max(16px, env(safe-area-inset-top))',
        paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[320px]"
      />

      <div className="relative flex-1 flex flex-col justify-center px-5 py-4">
        <div className="mx-auto w-full max-w-[390px]">
          {/* 1. Logo */}
          <div className="text-center mb-5">
            <div className="relative flex justify-center mb-5">
              <span aria-hidden="true" className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-28 h-28 rounded-full border border-[var(--mg-accent-border)]" />
              <span aria-hidden="true" className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[4.5rem] h-[4.5rem] rounded-full border border-[var(--mg-accent-border)]" />
              <span
                className="relative inline-flex items-center justify-center w-16 h-16 rounded-full border border-[var(--mg-accent-border)]"
                style={{ background: 'var(--mg-hero)' }}
              >
                <Shield className="w-8 h-8 text-white" aria-hidden="true" />
              </span>
            </div>
            <p className="text-[13px] font-bold uppercase tracking-[0.09em] text-[var(--mg-accent)]">MacGuard</p>
            <h1 className="mt-3 text-[26px] leading-[1.15] font-extrabold tracking-[-0.02em] text-[var(--mg-ink)]">
              {standalone ? 'Connexion à votre box' : 'Connexion à MacGuard'}
            </h1>
            <p className="mt-1.5 text-[13px] leading-snug text-[var(--mg-ink-muted)]">
              {standalone ? 'Connectez-vous au routeur depuis ce téléphone.' : "Accédez à la console d'administration."}
            </p>
          </div>

          {/* 3. Carte */}
          <section
            key={shakeKey}
            className={`mg-login-enter rounded-[20px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-5 sm:p-6 ${error ? 'mg-shake' : ''}`}
            
          >
            <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
              {standalone && (
                <div>
                  {!editAddress ? (
                    <div className="flex items-center justify-between gap-3 min-h-[44px] px-1">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-8 h-8 rounded-[10px] bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-muted)] flex items-center justify-center shrink-0">
                          <Server className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <span className="text-[13px] font-mono text-[var(--mg-ink-secondary)] truncate">{addressDisplay}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => { setEditAddress(true); window.setTimeout(() => serverRef.current?.focus(), 0); }}
                        className="shrink-0 text-[13px] font-bold text-[var(--mg-accent)] px-2 py-2 rounded-[10px] hover:bg-[var(--mg-accent-soft)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)]"
                      >
                        Modifier
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="mg-login-server" className="block text-[13px] font-bold text-[var(--mg-ink)]">Adresse de la box</label>
                        <button type="button" onClick={() => setEditAddress(false)} className="text-[12px] font-semibold text-[var(--mg-ink-muted)] px-1 py-1 cursor-pointer">OK</button>
                      </div>
                      <div className="relative">
                        <Server className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-[var(--mg-ink-muted)]" aria-hidden="true" />
                        <input
                          ref={serverRef}
                          id="mg-login-server"
                          type="url"
                          inputMode="url"
                          value={server}
                          onChange={(e) => { setServer(e.target.value); if (error) setError(''); }}
                          placeholder="http://192.168.100.1"
                          autoComplete="off"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          disabled={busy}
                          className="w-full h-[56px] rounded-[12px] border border-[var(--mg-border)] bg-[var(--mg-surface)] pl-11 pr-4 text-[14px] font-mono text-[var(--mg-ink)] placeholder:text-[var(--mg-ink-muted)] outline-none transition-all duration-150 focus:border-[var(--mg-accent)] focus:ring-4 focus:ring-[var(--mg-accent)]/10 disabled:bg-[var(--mg-surface-subtle)] disabled:text-[var(--mg-ink-muted)]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="mg-login-username" className="block text-[13px] font-bold text-[var(--mg-ink)]">
                  {standalone ? 'Identifiant' : "Identifiant"}
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-[var(--mg-ink-muted)]" aria-hidden="true" />
                  <input
                    ref={usernameRef}
                    id="mg-login-username"
                    type="text"
                    value={username}
                    onChange={(e) => { setUsername(e.target.value); if (error) setError(''); }}
                    placeholder="Identifiant administrateur"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoFocus={standalone ? !routerUsername : false}
                    disabled={busy}
                    className="w-full h-[56px] rounded-[12px] border border-[var(--mg-border)] bg-[var(--mg-surface)] pl-11 pr-4 text-[15px] text-[var(--mg-ink)] placeholder:text-[var(--mg-ink-muted)] outline-none transition-all duration-150 focus:border-[var(--mg-accent)] focus:ring-4 focus:ring-[var(--mg-accent)]/10 disabled:bg-[var(--mg-surface-subtle)] disabled:text-[var(--mg-ink-muted)]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="mg-login-password" className="block text-[13px] font-bold text-[var(--mg-ink)]">
                  Mot de passe
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-[var(--mg-ink-muted)]" aria-hidden="true" />
                  <input
                    ref={passwordRef}
                    id="mg-login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); if (error) setError(''); }}
                    placeholder="Mot de passe"
                    autoComplete="current-password"
                    autoFocus={standalone ? (Boolean(routerUsername) && !routerPassword) : true}
                    disabled={busy}
                    className="w-full h-[56px] rounded-[12px] border border-[var(--mg-border)] bg-[var(--mg-surface)] pl-11 pr-12 text-[15px] text-[var(--mg-ink)] placeholder:text-[var(--mg-ink-muted)] outline-none transition-all duration-150 focus:border-[var(--mg-accent)] focus:ring-4 focus:ring-[var(--mg-accent)]/10 disabled:bg-[var(--mg-surface-subtle)] disabled:text-[var(--mg-ink-muted)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    aria-pressed={showPassword}
                    disabled={busy}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-11 h-11 inline-flex items-center justify-center rounded-[12px] text-[var(--mg-ink-muted)] hover:bg-[var(--mg-surface-subtle)] hover:text-[var(--mg-ink)] cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)]"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" aria-hidden="true" /> : <Eye className="w-5 h-5" aria-hidden="true" />}
                  </button>
                </div>
              </div>

              {standalone && (
                <div className="flex items-center justify-between gap-3 min-h-[44px] py-0.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[13px] font-medium text-[var(--mg-ink)]">Se souvenir du mot de passe</span>
                    <button
                      type="button"
                      aria-label="Informations sur la mémorisation du mot de passe"
                      onClick={() => setRememberInfoOpen(true)}
                      className="w-8 h-8 inline-flex items-center justify-center rounded-full text-[var(--mg-ink-muted)] hover:bg-[var(--mg-surface-subtle)] cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)]"
                    >
                      <Info className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={remember}
                    aria-label="Se souvenir du mot de passe"
                    onClick={() => setRemember((v) => !v)}
                    disabled={busy}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border px-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)] focus-visible:ring-offset-2 disabled:opacity-60 ${
                      remember ? 'bg-[var(--mg-primary)] border-[var(--mg-accent)]' : 'bg-[var(--mg-border-strong)] border-[var(--mg-border-strong)]'
                    }`}
                  >
                    <span className={`block h-5 w-5 rounded-full bg-[var(--mg-surface)] shadow-sm transition-transform duration-200 ${remember ? 'translate-x-5' : 'translate-x-0'}`} aria-hidden="true" />
                  </button>
                </div>
              )}

              {standalone && (
                <div className="flex items-start gap-2 rounded-[12px] bg-[var(--mg-warning-soft)] border border-[var(--mg-warning-border)] px-3 py-2.5">
                  <AlertIcon className="w-4 h-4 text-[var(--mg-warning)] shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-[11.5px] leading-snug text-[var(--mg-warning)] break-words">
                    <span className="font-bold">Une seule connexion admin à la fois.</span>
                  </p>
                </div>
              )}

              {error && (
                <div role="alert" className="rounded-[10px] border border-[var(--mg-danger-border)] bg-[var(--mg-danger-soft)] px-3.5 py-3 text-[var(--mg-danger)]">
                  <p className="text-[12.5px] leading-snug font-semibold break-words">{error}</p>
                  <p className="mt-1.5 text-[11.5px] leading-snug text-[var(--mg-danger)] break-words">{SINGLE_ADMIN_MSG}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[56px] inline-flex items-center justify-center gap-2.5 rounded-[12px] text-white text-[16px] font-extrabold px-4 py-3 transition-all duration-150 cursor-pointer active:scale-[0.985] disabled:opacity-75 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)] focus-visible:ring-offset-2"
                style={{ background: 'var(--mg-primary)' }}
              >
                {busy ? (
                  <span className="w-5 h-5 border-2 border-white/35 border-t-white rounded-full animate-spin" aria-hidden="true" />
                ) : (
                  <Lock className="w-[18px] h-[18px]" aria-hidden="true" />
                )}
                <span>{busy ? 'Connexion en cours…' : 'Se connecter'}</span>
              </button>
            </form>
          </section>

          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-semibold text-[var(--mg-ink-muted)] hover:text-[var(--mg-accent)] cursor-pointer rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)]"
            >
              Besoin d'aide ?
            </button>
          </div>
        </div>
      </div>

      {/* Bottom sheet: aide */}
      {helpOpen && (
        <BottomSheet title="Besoin d'aide ?" onClose={() => setHelpOpen(false)}>
          <div className="space-y-3">
            <HelpRow icon={<Wifi className="w-4 h-4" aria-hidden="true" />} text="Connectez ce téléphone au Wi-Fi de la box." />
            <HelpRow icon={<KeyRound className="w-4 h-4" aria-hidden="true" />} text="Entrez l'adresse de la box, puis l'identifiant et le mot de passe administrateur." />
            <HelpRow icon={<Router className="w-4 h-4" aria-hidden="true" />} text="Si Android le demande, autorisez l'accès au réseau local." />
          </div>
        </BottomSheet>
      )}

      {/* Bottom sheet: info mémorisation */}
      {rememberInfoOpen && (
        <BottomSheet title="Se souvenir du mot de passe" onClose={() => setRememberInfoOpen(false)}>
          <p className="text-[14px] leading-relaxed text-[var(--mg-ink-secondary)]">
            Pratique pour vous reconnecter plus vite. À éviter sur un téléphone partagé. L'identifiant est toujours mémorisé ; le mot de passe seulement si vous cochez cette option.
          </p>
        </BottomSheet>
      )}
    </div>
  );
}

function HelpRow({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="w-8 h-8 rounded-[10px] bg-[var(--mg-accent-soft)] text-[var(--mg-accent)] flex items-center justify-center shrink-0">{icon}</span>
      <p className="text-[13px] leading-snug text-[var(--mg-ink-secondary)] pt-1.5 break-words">{text}</p>
    </div>
  );
}

function BottomSheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0B1120]/45 px-0 sm:px-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[520px] sm:mb-6 rounded-t-[24px] sm:rounded-[24px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-5 shadow-2xl"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[var(--mg-border-strong)]" aria-hidden="true" />
        <div className="flex items-center justify-between gap-3 mb-4">
          <h3 className="text-[17px] font-extrabold text-[var(--mg-ink)]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 inline-flex items-center justify-center rounded-[10px] text-[var(--mg-ink-muted)] hover:bg-[var(--mg-surface-subtle)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)]"
            aria-label="Fermer"
          >
            <ChevronDown className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function AlertIcon({ className, ...props }: React.SVGProps<SVGSVGElement> & { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  );
}
