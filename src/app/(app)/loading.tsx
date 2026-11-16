import { Mascote } from "@/components/Mascote";

/** Aparece na hora em que você toca num botão, enquanto a próxima tela carrega. */
export default function Carregando() {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3">
      <span className="sr-only">Carregando…</span>
      <div className="flex items-center gap-3 rounded-3xl bg-hero p-4 text-hero-text">
        <Mascote estado="pensando" tamanho={96} />
        <span className="font-pixel text-xs text-mint">CARREGANDO…</span>
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-20 animate-pulse rounded-2xl border border-line bg-surface" style={{ animationDelay: `${i * 120}ms` }} />
      ))}
    </div>
  );
}
