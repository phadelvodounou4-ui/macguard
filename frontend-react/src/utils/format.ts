export function norm(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function formatMac(input: string): string {
  const cleaned = input.replace(/[^a-fA-F0-9]/g, '').toUpperCase().slice(0, 12);
  const pairs = cleaned.match(/.{1,2}/g);
  return pairs ? pairs.join(':') : '';
}

export function isValidMac(mac: string): boolean {
  return /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac.toUpperCase().trim());
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Mo';
  const kb = 1024;
  const mb = kb * 1024;
  const gb = mb * 1024;
  if (bytes >= gb) {
    return `${(bytes / gb).toFixed(bytes >= 10 * gb ? 1 : 2).replace('.', ',')} Go`;
  }
  if (bytes >= mb) {
    return `${Math.round(bytes / mb)} Mo`;
  }
  return `${Math.max(1, Math.round(bytes / kb))} Ko`;
}

export function formatDurationRemaining(isoDate: string | null, nowMs = Date.now()): string {
  if (!isoDate) return 'Permanent';
  const diffMs = new Date(isoDate).getTime() - nowMs;
  if (diffMs <= 0) return 'Expiré';
  const totalMin = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const minutes = totalMin % 60;
  if (days > 0) return `${days} j ${hours} h`;
  if (hours > 0) return `${hours} h ${String(minutes).padStart(2, '0')} min`;
  return `${Math.max(1, minutes)} min`;
}

export function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days} j ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  return `${minutes} min`;
}

export function formatRelativeTime(isoDate: string, nowMs = Date.now()): string {
  const diffMs = nowMs - new Date(isoDate).getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return "À l'instant";
  if (min < 60) return `Il y a ${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `Il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Hier';
  return `Il y a ${days} j`;
}

export function formatTimeShort(isoDate: string): string {
  try {
    return new Date(isoDate).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '--:--';
  }
}

export function formatDateTimeFr(isoDate: string): string {
  try {
    return new Date(isoDate).toLocaleString('fr-FR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function dayGroupLabel(isoDate: string): string {
  const target = new Date(isoDate);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 86400000;
  const t = target.getTime();
  if (t >= startToday) return "Aujourd'hui";
  if (t >= startYesterday) return 'Hier';
  return target.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
  });
}

export function generateStrongPassword(length = 14): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#%-_';
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  return Array.from(values, (v) => chars[v % chars.length]).join('');
}

export function evaluatePasswordStrength(pw: string): { label: string; score: number } {
  if (!pw) return { label: 'Vide', score: 0 };
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (pw.length >= 12) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 1) return { label: 'Faible', score: 1 };
  if (score <= 3) return { label: 'Moyen', score: 2 };
  return { label: 'Robuste', score: 3 };
}
