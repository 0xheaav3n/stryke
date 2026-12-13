import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySessionToken } from "./session";

export async function isAuthenticated() {
  return verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value);
}

/** À appeler au début de chaque Server Action : le proxy ne suffit pas à lui seul. */
export async function requireAuth() {
  if (!(await isAuthenticated())) redirect("/login");
}
