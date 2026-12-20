import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, Server, Shield } from 'lucide-react';
import { Button } from './ui';

/** Nettoie l'adresse saisie : ajoute http:// si besoin, retire le / final. */
export function normalizeServerUrl(raw: string): string {
  let value = String(raw || '').trim();
  if (!value) return '';
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  return value.replace(/\/+$/, '');
}

function validateServerUrl(raw: string): { ok: boolean; url: string; message: string } {
  const value = normalizeServerUrl(raw);
  if (!value) {
    return {
      ok: false,
      url: '',
      message: "Indiquez l'adresse du serveur MacGuard (le PC sur lequel MacGuard est lancé).",
    };
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, url: '', message: "L'adresse doit commencer par http:// ou https://." };
    }
    if (!parsed.hostname) {
      return { ok: false, url: '', message: "Adresse de serveur invalide. Exemple : http://192.168.100.9:8080" };
    }
  } catch {
    return { ok: false, url: '', message: "Adresse de serveur invalide. Exemple : http://192.168.100.9:8080" };
  }
  return { ok: true, url: value, message: '' };
}

export function LoginScreen({
  onLogin,
  notice,
  serverUrl = '',
  showServerField = false,
}: {
  onLogin: (password: string, serverUrl: string) => Promise<void>;
  notice?: string;
  serverUrl?: string;
  showServerField?: boolean;
}) {
  const [server, setServer] = useState(serverUrl);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setServer(serverUrl);
  }, [serverUrl]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;

    let target = '';
    if (showServerField) {
      const check = validateServerUrl(server);
      if (!check.ok) {
        setError(check.message);
        return;
      }
      target = check.url;
      setServer(check.url);
    }

    if (!password.trim()) {
      setError("Saisissez le mot de passe de l'interface.");
      return;
    }

    setError('');
    setBusy(true);
    try {
      await onLogin(password, target);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Connexion impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[var(--mg-canvas)]">
      {/* Panneau studio 3D gauche */}
      <div className="relative hidden lg:flex lg:col-span-6 flex-col justify-between p-10 overflow-hidden bg-gradient-to-br from-[#E6ECF6] via-[#F1F5FB] to-[#DDE6F5] border-r border-[var(--mg-border)]">
        <img
          src="/src/assets/images/login_studio_3d_1797724084651.jpg"
          alt="Bouclier de sécurité Wi-Fi en verre cobalt et anneaux de signal en aluminium brossé"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center mg-studio-img"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#0F172A]/85 via-[#0F172A]/45 to-[#0F172A]/65"
        />

        <div className="relative z-10 flex items-center gap-3">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-[var(--radius-control)] mg-logo-3d">
            <Shield className="w-5 h-5" />
          </span>
          <span className="text-[17px] font-bold tracking-tight text-white">MacGuard</span>
        </div>

        <div className="relative z-10 max-w-md space-y-3 text-white">
          <h2 className="text-white text-[32px] font-bold leading-[1.16] tracking-[-0.028em] [text-wrap:balance]">
            Un réseau calme, des accès maîtrisés.
          </h2>
          <p className="text-[15.5px] leading-[1.6] text-white/95 font-medium">
            Contrôlez chaque appareil autorisé sur votre box Celtis, planifiez des coupures automatiques et gardez une visibilité claire sur le Wi-Fi.
          </p>
        </div>
      </div>

      {/* Formulaire sculptural droit */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-[420px] mg-card p-8 sm:p-9 space-y-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5 lg:hidden mb-3">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-[var(--radius-control)] mg-logo-3d">
                <Shield className="w-4 h-4" />
              </span>
              <span className="text-[16px] font-bold text-[var(--mg-ink)]">MacGuard</span>
            </div>
            <h1 className="mg-display text-[25px]">Connexion à MacGuard</h1>
            <p className="mg-body-secondary">
              Saisissez votre mot de passe administrateur pour ouvrir la console de gestion Wi-Fi.
            </p>
          </div>

          {notice && (
            <div
              role="status"
              className="rounded-[var(--radius-control)] border border-[var(--mg-border)] bg-[var(--mg-surface-subtle)] px-3.5 py-3 text-[13px] font-medium text-[var(--mg-ink-secondary)] leading-relaxed"
            >
              {notice}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {showServerField && (
              <div className="space-y-1.5">
                <label htmlFor="mg-login-server" className="mg-label block">
                  Adresse du serveur MacGuard (PC)
                </label>
                <div className="relative">
                  <Server className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--mg-ink-muted)]" />
                  <input
                    id="mg-login-server"
                    type="url"
                    inputMode="url"
                    value={server}
                    onChange={(e) => {
                      setServer(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="http://192.168.100.9:8080"
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="mg-input pl-9 mg-mono text-[13px]"
                  />
                </div>
                <p className="mg-meta">
                  Adresse du PC sur lequel MacGuard est lancé (même Wi-Fi). Exemple : http://192.168.100.9:8080
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="mg-login-password" className="mg-label block">
                Mot de passe de l'interface
              </label>
              <div className="relative">
                <input
                  id="mg-login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Votre mot de passe"
                  autoComplete="current-password"
                  className="mg-input mg-input-password"
                  autoFocus={!showServerField}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 inline-flex items-center justify-center rounded text-[var(--mg-ink-muted)] hover:text-[var(--mg-ink)] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {error && (
                <p role="alert" className="text-[12.5px] font-medium text-[var(--mg-danger)]">
                  {error}
                </p>
              )}
            </div>

            <Button type="submit" variant="primary" size="lg" block disabled={busy}>
              <Lock className="w-4 h-4" />
              <span>{busy ? 'Connexion…' : 'Se connecter'}</span>
            </Button>
          </form>

          <p className="text-[12.5px] font-medium text-[var(--mg-ink-secondary)] text-center leading-relaxed">
            Mot de passe oublié ? Vérifiez <code className="mg-mono text-[var(--mg-ink)]">WEB_PASSWORD</code> dans le fichier <code className="mg-mono text-[var(--mg-ink)]">.env</code>.
          </p>
        </div>
      </div>
    </div>
  );
}
