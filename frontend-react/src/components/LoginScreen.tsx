import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Eye, EyeOff, KeyRound, Lock, Router, Server, Shield, User, Wifi } from 'lucide-react';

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

function getUrlFormatWarning(raw: string): string {
  const value = String(raw || '').trim();
  if (!value) return '';
  const normalized = normalizeServerUrl(value);
  try {
    const parsed = new URL(normalized);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      return "Le format de l'adresse semble incorrect. Exemple : http://192.168.100.1";
    }
  } catch {
    return "Le format de l'adresse semble incorrect. Exemple : http://192.168.100.1";
  }
  return '';
}

function getErrorSuggestion(message: string): string {
  const m = (message || '').toLowerCase();
  if (!m) return '';
  if (
    m.includes('joindre') ||
    m.includes('délai') ||
    m.includes('timeout') ||
    m.includes('réseau') ||
    m.includes('connect') ||
    m.includes('host')
  ) {
    return "Vérifiez que le téléphone est connecté au Wi-Fi de la box et que l'adresse est correcte.";
  }
  if (
    m.includes('authent') ||
    m.includes('mot de passe') ||
    m.includes('identifiant') ||
    m.includes('session') ||
    m.includes('connecté ailleurs') ||
    m.includes('administrateur')
  ) {
    return "Vérifiez les identifiants. Si une autre session administrateur est ouverte (PC/navigateur), déconnectez-la d'abord.";
  }
  return '';
}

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
  const [helpOpen, setHelpOpen] = useState(false);

  const serverRef = useRef<HTMLInputElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setServer(serverUrl); }, [serverUrl]);
  useEffect(() => { setUsername(routerUsername); }, [routerUsername]);
  useEffect(() => { setPassword(routerPassword); }, [routerPassword]);
  useEffect(() => { setRemember(rememberPassword); }, [rememberPassword]);

  const urlWarning = standalone ? getUrlFormatWarning(server) : '';
  const suggestion = getErrorSuggestion(error);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;

    let target = '';
    if (standalone) {
      const check = validateServerUrl(server, true);
      if (!server.trim()) {
        setError(check.message);
        serverRef.current?.focus();
        return;
      }
      // Avertissement de format seulement (pas bloquant) sauf URL vraiment inutilisable.
      if (check.url) {
        target = check.url;
        setServer(check.url);
      } else {
        target = normalizeServerUrl(server);
      }

      if (!username.trim()) {
        setError("Saisissez l'identifiant administrateur de la box.");
        usernameRef.current?.focus();
        return;
      }
    }

    if (!password.trim()) {
      setError(
        standalone
          ? "Saisissez le mot de passe administrateur de la box."
          : "Saisissez le mot de passe de l'interface.",
      );
      passwordRef.current?.focus();
      return;
    }

    setError('');
    setBusy(true);
    try {
      await onLogin(password, target, standalone ? username.trim() : undefined, standalone ? remember : undefined);
      if (!remember) setPassword('');
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : 'Connexion impossible.';
      setError(msg);
      // Focus sur le champ le plus pertinent.
      const lower = msg.toLowerCase();
      if (lower.includes('adresse') || lower.includes('joindre') || lower.includes('url')) {
        serverRef.current?.focus();
      } else {
        passwordRef.current?.focus();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#f4f5fb] text-[#111827] px-4 py-6 sm:py-10"
      style={{ fontFamily: 'Manrope, sans-serif', paddingTop: 'max(1.5rem, env(safe-area-inset-top))', paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
    >
      <div className="mx-auto w-full max-w-[520px]">
        {/* 1. En-tête */}
        <header className="mb-5 sm:mb-6">
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="inline-flex items-center justify-center w-12 h-12 rounded-[14px] shrink-0"
                style={{ background: 'linear-gradient(135deg, #5b5bd6 0%, #4338ca 100%)', boxShadow: '0 8px 18px rgba(67,56,202,0.28)' }}
              >
                <Shield className="w-6 h-6 text-white" aria-hidden="true" />
              </span>
              <span className="text-[20px] font-extrabold tracking-[-0.01em] text-[#111827]">MacGuard</span>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#eef2ff] border border-[#c7d2fe] text-[#4338ca] text-[12px] font-extrabold shrink-0">
              <Lock className="w-3 h-3" aria-hidden="true" />
              Accès sécurisé
            </span>
          </div>

          <h1 className="text-[26px] leading-[1.15] font-extrabold tracking-[-0.02em] text-[#111827]">
            {standalone ? 'Connexion à votre box' : 'Connexion à MacGuard'}
          </h1>
          <p className="mt-2 text-[14px] leading-relaxed text-[#4b5563] break-words">
            {standalone
              ? "Saisissez l'adresse de votre box et vos identifiants administrateur. MacGuard se connecte directement au routeur depuis ce téléphone, sans PC."
              : "Saisissez votre mot de passe administrateur pour ouvrir la console de gestion Wi-Fi."}
          </p>
        </header>

        {notice && (
          <div
            role="status"
            className="mb-4 rounded-[16px] border border-[#e5e7eb] bg-white px-4 py-3 text-[13px] font-medium text-[#4b5563] leading-relaxed shadow-[0_1px_2px_rgba(17,24,39,0.04)]"
          >
            {notice}
          </div>
        )}

        {/* 2. Formulaire */}
        <section className="rounded-[20px] border border-[#e5e7eb] bg-white shadow-[0_1px_3px_rgba(17,24,39,0.05)] p-4 sm:p-5">
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {standalone && (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="mg-login-server" className="block text-[14px] font-extrabold text-[#111827]">
                    Adresse de la box (routeur)
                  </label>
                  <div className="relative">
                    <Server className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-[#6b7280]" aria-hidden="true" />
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
                      aria-invalid={urlWarning ? true : undefined}
                      aria-describedby="mg-login-server-help"
                      className={`w-full h-[52px] rounded-[14px] border bg-white pl-11 pr-3.5 text-[15px] font-mono text-[#111827] placeholder:text-[#9ca3af] outline-none transition-colors disabled:bg-[#f9fafb] disabled:text-[#6b7280] ${
                        urlWarning
                          ? 'border-[#f59e0b] focus:border-[#d97706] focus:ring-2 focus:ring-[#f59e0b]/15'
                          : 'border-[#e5e7eb] focus:border-[#4338ca] focus:ring-2 focus:ring-[#4338ca]/15'
                      }`}
                    />
                  </div>
                  <p id="mg-login-server-help" className={`text-[12.5px] leading-snug break-words ${urlWarning ? 'text-[#b45309]' : 'text-[#4b5563]'}`}>
                    {urlWarning || "Souvent 192.168.100.1. À trouver sous la box ou dans les documents de l'opérateur."}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="mg-login-username" className="block text-[14px] font-extrabold text-[#111827]">
                    Identifiant administrateur de la box
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-[#6b7280]" aria-hidden="true" />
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
                      autoFocus={!routerUsername}
                      disabled={busy}
                      className="w-full h-[52px] rounded-[14px] border border-[#e5e7eb] bg-white pl-11 pr-3.5 text-[15px] text-[#111827] placeholder:text-[#9ca3af] outline-none transition-colors focus:border-[#4338ca] focus:ring-2 focus:ring-[#4338ca]/15 disabled:bg-[#f9fafb] disabled:text-[#6b7280]"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="space-y-1.5">
              <label htmlFor="mg-login-password" className="block text-[14px] font-extrabold text-[#111827]">
                {standalone ? 'Mot de passe administrateur de la box' : "Mot de passe de l'interface"}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-[#6b7280]" aria-hidden="true" />
                <input
                  ref={passwordRef}
                  id="mg-login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); if (error) setError(''); }}
                  placeholder={standalone ? 'Mot de passe administrateur de la box' : 'Votre mot de passe'}
                  autoComplete="current-password"
                  autoFocus={!standalone || (Boolean(routerUsername) && !routerPassword)}
                  disabled={busy}
                  className="w-full h-[52px] rounded-[14px] border border-[#e5e7eb] bg-white pl-11 pr-12 text-[15px] text-[#111827] placeholder:text-[#9ca3af] outline-none transition-colors focus:border-[#4338ca] focus:ring-2 focus:ring-[#4338ca]/15 disabled:bg-[#f9fafb] disabled:text-[#6b7280]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  aria-pressed={showPassword}
                  disabled={busy}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-11 h-11 inline-flex items-center justify-center rounded-[10px] text-[#4b5563] hover:bg-[#f3f4f6] hover:text-[#111827] cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338ca]"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" aria-hidden="true" /> : <Eye className="w-5 h-5" aria-hidden="true" />}
                </button>
              </div>
            </div>

            {standalone && (
              <div className="space-y-1">
                <label className="flex items-start gap-3 min-h-[44px] py-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    disabled={busy}
                    className="mt-0.5 h-6 w-6 rounded-[6px] border-[#9ca3af] accent-[#4338ca] shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold text-[#111827]">Se souvenir du mot de passe sur cet appareil</span>
                    <span className="block mt-0.5 text-[12.5px] leading-snug text-[#4b5563]">
                      Pratique pour vous reconnecter plus vite. À éviter sur un téléphone partagé. L'identifiant est toujours mémorisé ; le mot de passe seulement si vous cochez cette option.
                    </span>
                  </span>
                </label>
              </div>
            )}

            {standalone && (
              <div className="flex items-start gap-2.5 rounded-[14px] border border-[#fde68a] bg-[#fffbeb] p-3.5 text-[#92400e]">
                <span className="w-8 h-8 rounded-[8px] bg-[#fef3c7] text-[#b45309] flex items-center justify-center shrink-0">
                  <AlertIcon className="w-4 h-4" aria-hidden="true" />
                </span>
                <p className="text-[13px] leading-snug break-words">
                  <strong className="font-extrabold">Une seule connexion à la fois.</strong> La box n'accepte qu'une seule connexion administrateur à la fois : si vous êtes connecté ailleurs (navigateur/PC), déconnectez-vous d'abord.
                </p>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-[14px] border border-[#fecaca] bg-[#fef2f2] p-3.5 text-[#991b1b]"
              >
                <div className="flex items-start gap-2.5">
                  <AlertIcon className="w-4 h-4 text-[#b91c1c] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-[13px] leading-snug font-semibold break-words">{error}</p>
                    {suggestion && (
                      <p className="mt-1.5 text-[12.5px] leading-snug text-[#991b1b] break-words">{suggestion}</p>
                    )}
                  </div>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[52px] inline-flex items-center justify-center gap-2.5 rounded-[14px] bg-[#4338ca] text-white text-[16px] font-extrabold px-4 py-3 shadow-[0_8px_18px_rgba(67,56,202,0.28)] transition-all duration-150 cursor-pointer hover:bg-[#3730a3] active:scale-[0.99] disabled:opacity-70 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338ca] focus-visible:ring-offset-2"
            >
              {busy ? (
                <span className="w-5 h-5 border-2 border-white/35 border-t-white rounded-full animate-spin" aria-hidden="true" />
              ) : (
                <Lock className="w-5 h-5" aria-hidden="true" />
              )}
              <span>{busy ? 'Connexion en cours…' : 'Se connecter'}</span>
            </button>
          </form>
        </section>

        {/* 4. Avant de commencer */}
        {standalone && (
          <div className="mt-4 rounded-[20px] border border-[#e5e7eb] bg-white shadow-[0_1px_3px_rgba(17,24,39,0.05)] overflow-hidden">
            <button
              type="button"
              aria-expanded={helpOpen}
              aria-controls="mg-login-help"
              onClick={() => setHelpOpen((v) => !v)}
              className="w-full min-h-[52px] flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 text-left cursor-pointer hover:bg-[#f9fafb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#4338ca]"
            >
              <span className="text-[14px] font-extrabold text-[#111827]">Avant de commencer</span>
              <ChevronDown className={`w-5 h-5 text-[#4b5563] shrink-0 transition-transform ${helpOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {helpOpen && (
              <div id="mg-login-help" className="px-4 sm:px-5 pb-4 sm:pb-5 pt-1 space-y-3 border-t border-[#eef0f5]">
                <div className="flex items-start gap-3 pt-3">
                  <span className="w-8 h-8 rounded-[8px] bg-[#eef2ff] text-[#4338ca] flex items-center justify-center shrink-0">
                    <Wifi className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <p className="text-[13px] leading-snug text-[#4b5563] pt-1.5 break-words">Connectez ce téléphone au Wi-Fi de la box.</p>
                </div>
                <div className="flex items-start gap-3">
                  <span className="w-8 h-8 rounded-[8px] bg-[#eef2ff] text-[#4338ca] flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <p className="text-[13px] leading-snug text-[#4b5563] pt-1.5 break-words">Entrez l'adresse de la box, puis l'identifiant et le mot de passe administrateur.</p>
                </div>
                <div className="flex items-start gap-3">
                  <span className="w-8 h-8 rounded-[8px] bg-[#eef2ff] text-[#4338ca] flex items-center justify-center shrink-0">
                    <Router className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <p className="text-[13px] leading-snug text-[#4b5563] pt-1.5 break-words">Si Android le demande, autorisez l'accès au réseau local.</p>
                </div>
              </div>
            )}
          </div>
        )}

        {!standalone && (
          <p className="mt-4 text-[12.5px] font-medium text-[#4b5563] text-center leading-relaxed">
            Mot de passe oublié ? Vérifiez <code className="px-1.5 py-0.5 rounded-[6px] bg-[#f3f4f6] text-[#111827] font-mono text-[11.5px]">WEB_PASSWORD</code> dans le fichier <code className="px-1.5 py-0.5 rounded-[6px] bg-[#f3f4f6] text-[#111827] font-mono text-[11.5px]">.env</code>.
          </p>
        )}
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
