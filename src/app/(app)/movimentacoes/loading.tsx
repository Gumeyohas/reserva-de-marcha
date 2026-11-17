export default function Carregando() {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-4">
      <span className="sr-only">Carregando movimentações…</span>
      <div className="flex items-center justify-between gap-3">
        <div className="sk h-9 w-52" />
        <div className="sk h-11 w-40" />
      </div>
      <div className="flex flex-wrap justify-between gap-3">
        <div className="sk h-12 w-64" />
        <div className="sk h-12 w-full max-w-md" />
      </div>
      <div className="flex flex-wrap gap-2">
        {[64, 92, 88, 120, 104, 90].map((w, i) => (
          <div key={i} className="sk h-10 rounded-full" style={{ width: w }} />
        ))}
      </div>
      <div className="flex flex-col gap-2">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="sk h-14" style={{ animationDelay: `${i * 60}ms` }} />
        ))}
      </div>
    </div>
  );
}
