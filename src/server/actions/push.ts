"use server";

import { db } from "@/server/db";
import { requireAuth } from "@/server/auth/guard";
import { DEFAULT_PREFS, type NotifyPrefs } from "@/features/notify/events";
import { parsePrefs, sendToAll } from "@/server/services/push";

interface SubJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}
const valid = (s: SubJson) => typeof s?.endpoint === "string" && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 1000 && typeof s.keys?.p256dh === "string" && typeof s.keys?.auth === "string";

export async function subscribePushAction(sub: SubJson, prefs: NotifyPrefs = DEFAULT_PREFS) {
  await requireAuth();
  if (!valid(sub)) return { ok: false as const };
  const p = JSON.stringify({ ...DEFAULT_PREFS, ...prefs });
  await db.pushSubscription.upsert({ where: { endpoint: sub.endpoint }, create: { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, prefs: p }, update: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
  return { ok: true as const };
}

export async function unsubscribePushAction(endpoint: string) {
  await requireAuth();
  await db.pushSubscription.deleteMany({ where: { endpoint } });
}

export async function pushPrefsAction(endpoint: string) {
  await requireAuth();
  const row = await db.pushSubscription.findUnique({ where: { endpoint } });
  return row ? parsePrefs(row.prefs) : null;
}

export async function setPushPrefsAction(endpoint: string, prefs: NotifyPrefs) {
  await requireAuth();
  await db.pushSubscription.updateMany({ where: { endpoint }, data: { prefs: JSON.stringify({ ...DEFAULT_PREFS, ...prefs }) } });
}

export async function testPushAction() {
  await requireAuth();
  return sendToAll([{ kind: "goal", tag: "test", title: "⚽ Notifications activées", body: "Tu recevras les buts de tes matchs et le résultat de tes paris.", url: "/" }]);
}
