"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Download,
  Link2,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from "lucide-react";
import { APP_NAME } from "@/lib/config";

/** Évènement Chrome/Android permettant d'afficher la vraie fenêtre d'installation. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type Platform = "ios" | "ios-other-browser" | "android" | "desktop";

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  const ios =
    /iPhone|iPad|iPod/.test(ua) ||
    (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  if (ios)
    return /CriOS|FxiOS|EdgiOS|OPiOS|Instagram|FBAN|FBAV|Line\//.test(ua)
      ? "ios-other-browser"
      : "ios";
  if (/Android/.test(ua)) return "android";
  return "desktop";
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * Partager le lien de Stryke et l'ajouter à l'écran d'accueil (icône Stryke, plein écran).
 * iPhone : Safari n'autorise pas d'installation automatique, on guide en 3 étapes.
 * Android / Chrome : vraie fenêtre d'installation quand le navigateur la propose.
 */
export function InstallApp({ variant }: { variant: "icon" | "row" | "card" }) {
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<Platform>("desktop");
  const [installed, setInstalled] = useState(false);
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const openSheet = () => {
    setPlatform(detectPlatform());
    setInstalled((was) => was || isStandalone());
    setOpen(true);
  };

  const link = () => `${window.location.origin}/`;

  const share = async () => {
    const url = link();
    if (navigator.share) {
      try {
        await navigator.share({
          title: APP_NAME,
          text: `${APP_NAME} — accès privé (code requis)`,
          url,
        });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return; // partage annulé
      }
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt("Copiez le lien :", url);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const install = async () => {
    if (!prompt) return;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === "accepted") setInstalled(true);
    setPrompt(null);
  };

  const trigger =
    variant === "icon" ? (
      <button
        onClick={openSheet}
        className="rounded-lg p-2 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
        aria-label="Partager ou installer l'application"
      >
        <Share className="size-4" />
      </button>
    ) : variant === "row" ? (
      <button
        onClick={openSheet}
        className="inline-flex items-center gap-2 rounded-lg p-2 text-xs text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
      >
        <Smartphone className="size-4" />
        Partager · Installer
      </button>
    ) : (
      <button
        onClick={openSheet}
        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-line-strong px-4 py-2.5 text-xs text-ink-2 transition-colors hover:text-ink"
      >
        <PlusSquare className="size-4" />
        Ajouter Stryke à l&apos;écran d&apos;accueil
      </button>
    );

  return (
    <>
      {trigger}
      {/* Rendu dans <body> : un parent avec flou (en-tête) piégerait le panneau « fixed » dans sa zone. */}
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center"
            onClick={() => setOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="install-title"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-t-3xl border border-line bg-surface p-5 pb-[calc(var(--safe-bottom)+1.25rem)] sm:rounded-3xl sm:pb-5"
            >
              <div className="flex items-start gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/icons/icon-192.png"
                  alt=""
                  width={56}
                  height={56}
                  className="size-14 rounded-2xl"
                />
                <div className="min-w-0 flex-1">
                  <h2 id="install-title" className="text-base font-semibold">
                    {APP_NAME}
                  </h2>
                  <p className="text-xs text-ink-3">
                    Application privée · code d&apos;accès requis
                  </p>
                </div>
                <button
                  onClick={() => setOpen(false)}
                  className="rounded-lg p-1.5 text-ink-3 hover:text-ink"
                  aria-label="Fermer"
                >
                  <X className="size-4" />
                </button>
              </div>

              <button
                onClick={share}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-bg"
              >
                {copied ? (
                  <Check className="size-4" />
                ) : (
                  <Link2 className="size-4" />
                )}
                {copied ? "Lien copié" : "Partager le lien"}
              </button>
              <p className="mt-2 text-center text-[11px] text-ink-3">
                La personne qui reçoit le lien devra entrer le code
                d&apos;accès.
              </p>

              <div className="mt-5 border-t border-line pt-4">
                <h3 className="mb-3 text-sm font-medium">
                  Sur l&apos;écran d&apos;accueil
                </h3>
                {installed ? (
                  <p className="flex items-center gap-2 text-xs text-ink-2">
                    <Check className="size-4 text-accent" /> Stryke est déjà
                    installé sur cet appareil.
                  </p>
                ) : prompt ? (
                  <button
                    onClick={install}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-line-strong px-4 py-2.5 text-sm"
                  >
                    <Download className="size-4" /> Installer Stryke
                  </button>
                ) : platform === "ios" ? (
                  <ol className="space-y-2.5 text-xs text-ink-2">
                    <Step n={1}>
                      Touchez{" "}
                      <Share className="mx-0.5 inline size-3.5 align-[-2px] text-accent" />{" "}
                      <b>Partager</b> dans la barre de Safari.
                    </Step>
                    <Step n={2}>
                      Choisissez{" "}
                      <PlusSquare className="mx-0.5 inline size-3.5 align-[-2px] text-accent" />{" "}
                      <b>Sur l&apos;écran d&apos;accueil</b> (faites défiler si
                      besoin).
                    </Step>
                    <Step n={3}>
                      Touchez <b>Ajouter</b> : l&apos;icône Stryke apparaît et
                      l&apos;app s&apos;ouvre en plein écran.
                    </Step>
                  </ol>
                ) : platform === "ios-other-browser" ? (
                  <p className="text-xs text-ink-2">
                    Ouvrez ce lien dans <b>Safari</b> (bouton « Partager le lien
                    » puis « Copier », et collez-le dans Safari), puis touchez
                    Partager → Sur l&apos;écran d&apos;accueil.
                  </p>
                ) : platform === "android" ? (
                  <p className="text-xs text-ink-2">
                    Dans Chrome, ouvrez le menu <b>⋮</b> puis{" "}
                    <b>Ajouter à l&apos;écran d&apos;accueil</b> (ou{" "}
                    <b>Installer l&apos;application</b>).
                  </p>
                ) : (
                  <p className="text-xs text-ink-2">
                    Sur ordinateur, utilisez l&apos;icône d&apos;installation
                    dans la barre d&apos;adresse (Chrome, Edge). Sur iPhone,
                    ouvrez le lien dans Safari.
                  </p>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent/15 text-[10px] font-semibold text-accent">
        {n}
      </span>
      <span className="leading-relaxed">{children}</span>
    </li>
  );
}
