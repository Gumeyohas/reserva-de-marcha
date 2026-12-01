import { cache } from "react";
import { eq } from "drizzle-orm";
import { userSettings } from "@/db/schema";
import type { DB } from "@/db/types";
import { audit } from "./audit";

/** Valores iniciais oficiais da especificação; ajustáveis em Ajustes. */
export const PADRAO = { healthAllowanceCents: 200000, savingsGoalCents: 76000 } as const;

export const getSettings = cache(async function getSettings(db: DB, userId: string) {
  const [s] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
  return {
    netIncomeCents: s?.netIncomeCents ?? null,
    healthAllowanceCents: s?.healthAllowanceCents ?? PADRAO.healthAllowanceCents,
    savingsGoalCents: s?.savingsGoalCents ?? PADRAO.savingsGoalCents,
    freeSpendingCents: s?.freeSpendingCents ?? null,
    freeSpendingCardId: s?.freeSpendingCardId ?? null,
    captureTokenHint: s?.captureTokenHint ?? null,
    dailyBrief: s?.dailyBrief ?? true,
  };
});

export async function setSettings(
  db: DB,
  userId: string,
  v: Partial<{
    netIncomeCents: number | null;
    healthAllowanceCents: number | null;
    savingsGoalCents: number | null;
    freeSpendingCents: number | null;
    freeSpendingCardId: string | null;
    dailyBrief: boolean;
  }>,
) {
  await db
    .insert(userSettings)
    .values({ userId, ...v })
    .onConflictDoUpdate({ target: userSettings.userId, set: { ...v, updatedAt: new Date() } });
  await audit(db, userId, "update", "user_settings", null, { campos: Object.keys(v) });
}
