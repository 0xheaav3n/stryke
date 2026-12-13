"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { authConfigured, createSessionToken, passwordMatches, SESSION_COOKIE, SESSION_DAYS } from "@/server/auth/session";

export interface LoginState {
  error: string | null;
}

/** Freinage des essais : après 5 échecs depuis une même adresse, 30 s d'attente. */
const g = globalThis as unknown as { __strykeLogin?: Map<string, { fails: number; until: number }> };
const attempts = (g.__strykeLogin ??= new Map());

const safeNext = (v: FormDataEntryValue | null) => {
  const s = typeof v === "string" ? v : "";
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/login") ? s : "/";
};

export async function loginAction(_: LoginState, form: FormData): Promise<LoginState> {
  if (!authConfigured()) return { error: "Code d'accès non configuré sur le serveur (APP_PASSWORD dans .env)." };
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  const now = Date.now();
  const a = attempts.get(ip) ?? { fails: 0, until: 0 };
  if (a.until > now) return { error: `Trop d'essais. Réessayez dans ${Math.ceil((a.until - now) / 1000)} s.` };

  const password = String(form.get("password") ?? "");
  if (!passwordMatches(password)) {
    a.fails++;
    if (a.fails >= 5) Object.assign(a, { fails: 0, until: now + 30_000 });
    attempts.set(ip, a);
    await new Promise((r) => setTimeout(r, 400));
    return { error: "Code d'accès incorrect." };
  }
  attempts.delete(ip);
  const https = (h.get("x-forwarded-proto") ?? "").includes("https") || (h.get("origin") ?? "").startsWith("https://");
  (await cookies()).set(SESSION_COOKIE, createSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: https,
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
  // Destination : champ du formulaire, sinon le paramètre ?next= de la page de connexion (formulaire envoyé avant hydratation).
  let next = safeNext(form.get("next"));
  if (next === "/") {
    try {
      next = safeNext(new URL(h.get("referer") ?? "").searchParams.get("next"));
    } catch {
      /* pas de referer exploitable */
    }
  }
  redirect(next);
}

export async function logoutAction() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
