/** Aparece na hora do toque, com o formato de uma tela do app, enquanto a próxima carrega. */
export default function Carregando() {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-4">
      <span className="sr-only">Carregando…</span>
      <div className="flex items-center justify-between gap-3">
        <div className="sk h-9 w-56" />
        <div className="sk hidden h-11 w-44 sm:block" />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="sk h-40 md:col-span-2" />
        <div className="sk h-40" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="sk h-24" style={{ animationDelay: `${i * 80}ms` }} />
        ))}
      </div>
      <div className="sk h-72" />
    </div>
  );
}
