"use client";

import { useEffect, useState, useTransition } from "react";
import { Bell, BellOff, Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { DEFAULT_PREFS, type NotifyKind, type NotifyPrefs } from "./events";
import { pushPrefsAction, setPushPrefsAction, subscribePushAction, testPushAction, unsubscribePushAction } from "@/server/actions/push";

const LABELS: [NotifyKind, string][] = [
  ["goal", "Buts de mes matchs"],
  ["bet", "Pari gagné ou perdu"],
  ["kickoff", "Coup d'envoi"],
  ["end", "Fin du match"],
  ["red", "Cartons rouges"],
  ["reminder", "Rappel 1 h avant un match de mes équipes"],
];

function keyBytes(b64: string) {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

type Status = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on";

/** Réglages des notifications du direct : activer sur cet appareil, choisir quoi recevoir, tester. */
export function NotifySettings({ vapidKey }: { vapidKey: string | null }) {
  const [status, setStatus] = useState<Status>("loading");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<NotifyPrefs>(DEFAULT_PREFS);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const run = async () => {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const installed = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setStatus(ios && !installed ? "ios-install" : "unsupported");
      if (Notification.permission === "denied") return setStatus("denied");
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (!sub) return setStatus("off");
      setEndpoint(sub.endpoint);
      const p = await pushPrefsAction(sub.endpoint).catch(() => null);
      if (!p) return setStatus("off"); // abonnement inconnu du serveur : on le refera
      setPrefs(p);
      setStatus("on");
    };
    run().catch(() => setStatus("unsupported"));
  }, []);

  const enable = () =>
    start(async () => {
      setMsg(null);
      try {
        if (!vapidKey) return setMsg("Les notifications ne sont pas encore configurées sur le serveur.");
        const perm = await Notification.requestPermission();
        if (perm !== "granted") return setStatus(perm === "denied" ? "denied" : "off");
        const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        await navigator.serviceWorker.ready;
        const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey) }));
        const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
        const r = await subscribePushAction(json, prefs);
        if (!r.ok) return setMsg("L'abonnement a échoué.");
        setEndpoint(sub.endpoint);
        setStatus("on");
      } catch {
        setMsg("Impossible d'activer les notifications sur cet appareil.");
      }
    });
  const disable = () =>
    start(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await unsubscribePushAction(sub.endpoint).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
      setEndpoint(null);
      setStatus("off");
    });
  const toggle = (k: NotifyKind) => {
    const next = { ...prefs, [k]: !prefs[k] };
    setPrefs(next);
    if (endpoint) start(() => setPushPrefsAction(endpoint, next));
  };
  const test = () =>
    start(async () => {
      const n = await testPushAction().catch(() => 0);
      setMsg(n ? "Notification envoyée." : "Rien n'est parti : vérifie les réglages du serveur.");
    });

  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">Notifications du direct</p>
      {status === "loading" && <p className="mt-2 text-sm text-ink-3">…</p>}
      {status === "unsupported" && <p className="mt-2 text-sm text-ink-3">Ce navigateur ne reçoit pas les notifications web.</p>}
      {status === "ios-install" && (
        <p className="mt-2 text-sm text-ink-2">
          Sur iPhone, ajoute d&apos;abord Stryke à l&apos;écran d&apos;accueil (bouton Partager, puis « Sur l&apos;écran d&apos;accueil »), ouvre l&apos;app depuis l&apos;icône et reviens ici. iOS 16.4 ou plus récent.
        </p>
      )}
      {status === "denied" && <p className="mt-2 text-sm text-ink-2">Les notifications sont bloquées pour Stryke. Autorise-les dans les réglages du téléphone, puis reviens ici.</p>}
      {status === "off" && (
        <>
          <p className="mt-2 text-sm text-ink-2">Un message à chaque but de tes matchs, au coup d&apos;envoi et quand un pari passe.</p>
          <button type="button" onClick={enable} disabled={pending} className="mt-3 flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-bg disabled:opacity-60">
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Bell className="size-4" aria-hidden />} Activer sur cet appareil
          </button>
        </>
      )}
      {status === "on" && (
        <>
          <ul className="mt-2 divide-y divide-line">
            {LABELS.map(([k, label]) => (
              <li key={k}>
                <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
                  {label}
                  <input type="checkbox" role="switch" checked={prefs[k]} onChange={() => toggle(k)} className={cn("size-5 accent-[var(--color-accent)]")} />
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={test} disabled={pending} className="flex min-h-10 items-center gap-2 rounded-xl border border-line-strong px-3 text-sm font-medium">
              <Bell className="size-4" aria-hidden /> Tester
            </button>
            <button type="button" onClick={disable} disabled={pending} className="flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm text-ink-3">
              <BellOff className="size-4" aria-hidden /> Désactiver
            </button>
          </div>
        </>
      )}
      {msg && <p className="mt-2 text-xs text-ink-3">{msg}</p>}
    </div>
  );
}
