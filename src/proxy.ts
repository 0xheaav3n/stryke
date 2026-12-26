import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/server/auth/session";

/** Toute l'application est protégée par le code d'accès, sauf la page de connexion et les fichiers statiques. */
export function proxy(request: NextRequest) {
  if (verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  // tâche planifiée : la route vérifie elle-même son jeton
  if (pathname === "/api/cron/refresh" || pathname === "/api/cron/lab") return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "non_authentifie" }, { status: 401 });
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname !== "/" ? `?next=${encodeURIComponent(pathname + search)}` : "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|manifest.webmanifest|sw.js|icons/).*)"],
};
