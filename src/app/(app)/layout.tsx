import { Suspense } from "react";
import { Avisos } from "@/components/Avisos";
import { BottomNav } from "@/components/BottomNav";
import { NavProgress } from "@/components/NavProgress";
import { Sidebar } from "@/components/Sidebar";
import { db } from "@/db/client";
import { seedUser } from "@/db/seed";
import { requireUser } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // Primeira entrada: cria instituições e categorias iniciais (idempotente)
  await seedUser(db, user.id);
  return (
    <div className="lg:flex">
      <Suspense>
        <NavProgress />
      </Suspense>
      <Sidebar nome={user.name} />
      <main className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-4 px-4 pb-28 pt-5 sm:px-6 lg:px-10 lg:pb-14 lg:pt-8">{children}</main>
      <BottomNav />
      <Avisos />
    </div>
  );
}
