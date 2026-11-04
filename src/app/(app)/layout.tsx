import { BottomNav } from "@/components/BottomNav";
import { db } from "@/db/client";
import { seedUser } from "@/db/seed";
import { requireUser } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // Primeira entrada: cria instituições e categorias iniciais (idempotente)
  await seedUser(db, user.id);
  return (
    <>
      <main className="mx-auto flex max-w-lg flex-col gap-3 px-4 pb-28 pt-5">{children}</main>
      <BottomNav />
    </>
  );
}
