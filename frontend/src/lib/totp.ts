// TOTP-Berechnung im Client (RFC 6238) via otpauth. Codes brauchen nur Zeit+Seed
// -> funktionieren vollständig offline.
import { Secret, TOTP, URI } from "otpauth";

export interface TotpData {
  issuer: string;
  label: string;
  secret: string; // Base32
  algorithm: string; // SHA1 | SHA256 | SHA512
  digits: number;
  period: number;
  // --- Optionale Darstellungs-/Sortier-Metadaten ---
  // Werden im verschlüsselten Eintrag mitgespeichert (Zero-Knowledge bleibt
  // erhalten) und von der Code-Berechnung ignoriert.
  color?: string; // Akzentfarbe als 6-stelliger Hex (#33a78c)
  icon?: string; // Emoji als Symbol
  favorite?: boolean; // oben angeheftet
  order?: number; // manuelle Reihenfolge (kleiner = weiter oben)
}

// Offset (ms) zwischen Server- und lokaler Uhr. Codes werden gegen die
// Serverzeit gerechnet, damit eine falsch gestellte Geräteuhr keine ungültigen
// TOTP-Codes erzeugt. Wird nach jedem Vault-Load aus server_time gesetzt.
let clockOffsetMs = 0;
// Höchstens so viel Abweichung wird vom Server übernommen. Größere Sprünge
// ignorieren wir: ein manipulierter Server könnte sonst die Uhr weit vorstellen
// und Codes für die Zukunft erzeugen lassen.
const MAX_CLOCK_OFFSET_MS = 5 * 60 * 1000;

export function setClockOffsetFromServerTime(serverTimeIso: string): void {
  const server = Date.parse(serverTimeIso);
  if (Number.isNaN(server)) return; // ungültige Angabe -> Offset unverändert lassen
  const offset = server - Date.now();
  if (Math.abs(offset) > MAX_CLOCK_OFFSET_MS) {
    console.warn("[SelfAuth] Server-Uhr weicht mehr als 5 Minuten ab – wird ignoriert.");
    clockOffsetMs = 0;
    return;
  }
  clockOffsetMs = offset;
}

// Aktuelle, um den Server-Offset korrigierte Zeit in Millisekunden.
export function correctedNow(): number {
  return Date.now() + clockOffsetMs;
}

export function normalizeSecret(raw: string): string {
  return raw.replace(/\s/g, "").toUpperCase();
}

const ALLOWED_ALGORITHMS = ["SHA1", "SHA256", "SHA512"];

// Prüft Werte aus nicht vertrauenswürdigen Quellen (QR-Code, URI, Backup-Datei).
// Ohne diese Grenzen könnte z. B. period=0 jede Code-Berechnung abstürzen lassen.
export const INVALID_ACCOUNT_MSG = "Ungültige Kontodaten (Secret, Algorithmus, Ziffern oder Laufzeit).";

export function validateTotpData(d: TotpData): TotpData {
  const bad = () => new Error(INVALID_ACCOUNT_MSG);
  if (!d || typeof d.secret !== "string" || !validSecret(d.secret)) throw bad();
  const algorithm = String(d.algorithm || "SHA1").toUpperCase();
  if (!ALLOWED_ALGORITHMS.includes(algorithm)) throw bad();
  const digits = d.digits ?? 6;
  if (!Number.isInteger(digits) || digits < 4 || digits > 10) throw bad();
  const period = d.period ?? 30;
  if (!Number.isInteger(period) || period < 5 || period > 300) throw bad();
  return {
    ...d,
    issuer: String(d.issuer ?? "").slice(0, 200),
    label: String(d.label ?? "").slice(0, 200),
    secret: normalizeSecret(d.secret),
    algorithm,
    digits,
    period,
  };
}

export function parseOtpauthUri(uri: string): TotpData {
  const o = URI.parse(uri.trim());
  if (!(o instanceof TOTP)) throw new Error("Nur TOTP wird unterstützt (kein HOTP).");
  return validateTotpData({
    issuer: o.issuer ?? "",
    label: o.label ?? "",
    secret: o.secret.base32,
    algorithm: o.algorithm,
    digits: o.digits,
    period: o.period,
  });
}

function makeTotp(d: TotpData): TOTP {
  return new TOTP({
    issuer: d.issuer,
    label: d.label || d.issuer || "Konto",
    algorithm: d.algorithm || "SHA1",
    digits: d.digits || 6,
    period: d.period || 30,
    secret: Secret.fromBase32(normalizeSecret(d.secret)),
  });
}

export interface CodeState {
  code: string;
  remaining: number; // Sekunden bis Rotation
  period: number;
}

export function currentCode(d: TotpData): CodeState {
  const period = d.period || 30;
  const now = correctedNow();
  const code = makeTotp(d).generate({ timestamp: now });
  const remaining = period - (Math.floor(now / 1000) % period);
  return { code, remaining, period };
}

export function formatCode(code: string): string {
  // 6 Ziffern -> "123 456", 8 -> "1234 5678"
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`;
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`;
  return code;
}

export function validSecret(secret: string): boolean {
  try {
    Secret.fromBase32(normalizeSecret(secret));
    return normalizeSecret(secret).length >= 16;
  } catch {
    return false;
  }
}
