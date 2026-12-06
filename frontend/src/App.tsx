import { useCallback, useEffect, useState } from "react";
import { Unlock } from "./pages/Unlock";
import { VaultView } from "./pages/Vault";
import { loadEntries, type DecryptedEntry, type Session } from "./lib/vault";
import { api, getToken, setToken } from "./lib/api";
import { keyFromB64, keyToB64 } from "./lib/crypto";
import { nativeClearVaultKey, nativeGetVaultKey, nativeSaveVaultKey } from "./lib/native";
import { useLang } from "./lib/i18n";

type Phase = "locked" | "unlocking" | "unlocked";

export function App() {
  const { t } = useLang();
  const [phase, setPhase] = useState<Phase>("locked");
  const [session, setSession] = useState<Session | null>(null);
  const [entries, setEntries] = useState<DecryptedEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Anzahl beim letzten Laden nicht entschlüsselbarer Einträge -> im Tresor als
  // Hinweis anzeigen, damit fehlende Einträge nicht wie Datenverlust wirken.
  const [failedCount, setFailedCount] = useState(0);

  const onUnlocked = useCallback(async (s: Session) => {
    setPhase("unlocking");
    setError(null);
    try {
      const loaded = await loadEntries(s.vaultKey);
      setSession(s);
      setEntries(loaded.entries);
      setFailedCount(loaded.failed);
      setPhase("unlocked");
      // Vault-Key für künftigen Biometrie-Unlock in der nativen App sichern.
      try {
        nativeSaveVaultKey(await keyToB64(s.vaultKey));
      } catch {
        /* kein nativer Host */
      }
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t("Konnte Tresor nicht laden"));
      setPhase("locked");
    }
  }, []);

  const lock = useCallback(() => {
    // Token beim Server widerrufen (Fehler egal — lokal wird trotzdem gesperrt).
    if (getToken()) api.logout().catch(() => undefined);
    setToken(null);
    nativeClearVaultKey();
    setSession(null);
    setEntries([]);
    setPhase("locked");
  }, []);

  // Auto-Sperre: nach 5 Minuten ohne Eingabe (oder 5 Minuten im Hintergrund)
  // wird der Tresor gesperrt, damit er in einem offen vergessenen Tab nicht
  // dauerhaft entschlüsselt bleibt.
  useEffect(() => {
    if (phase !== "unlocked") return;
    const IDLE_MS = 5 * 60 * 1000;
    let last = Date.now();
    const touch = () => {
      last = Date.now();
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    events.forEach((ev) => window.addEventListener(ev, touch, { passive: true }));
    const check = () => {
      if (Date.now() - last > IDLE_MS) lock();
    };
    const id = window.setInterval(check, 15000);
    document.addEventListener("visibilitychange", check);
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, touch));
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", check);
    };
  }, [phase, lock]);

  // Biometrie-Unlock (native App): Fingerabdruck gibt den gespeicherten Vault-Key
  // frei -> direkter Einstieg ohne Master-Passwort, sofern das Token noch gilt.
  useEffect(() => {
    const token = getToken();
    const keyB64 = nativeGetVaultKey();
    if (!token || !keyB64) return;
    let cancelled = false;
    setPhase("unlocking");
    (async () => {
      try {
        const vaultKey = await keyFromB64(keyB64);
        const loaded = await loadEntries(vaultKey);
        if (cancelled) return;
        setSession({ email: "", vaultKey });
        setEntries(loaded.entries);
        setFailedCount(loaded.failed);
        setPhase("unlocked");
      } catch {
        if (cancelled) return;
        nativeClearVaultKey();
        setPhase("locked");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (phase === "unlocked" && session) {
    return (
      <VaultView
        session={session}
        entries={entries}
        setEntries={setEntries}
        onLock={lock}
        failedCount={failedCount}
      />
    );
  }

  return <Unlock onUnlocked={onUnlocked} busy={phase === "unlocking"} externalError={error} />;
}
