"use client";

import { useActionState, useRef } from "react";
import { anexar } from "../actions";

export function AttachmentForm({ transactionId }: { transactionId: string }) {
  const [state, action, pending] = useActionState(anexar, null);
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-2">
      <input type="hidden" name="transactionId" value={transactionId} />
      <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-surface px-3 text-sm font-bold text-accent">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m21.4 11.6-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
        </svg>
        {pending ? "Enviando…" : "Anexar comprovante ou nota"}
        <input
          type="file"
          name="arquivo"
          accept="application/pdf,image/jpeg,image/png,image/webp,image/heic"
          className="sr-only"
          disabled={pending} aria-busy={pending}
          onChange={() => ref.current?.requestSubmit()}
        />
      </label>
      <p className="text-xs text-muted">PDF ou foto, até 4 MB. Fica guardado em pasta privada, só você abre.</p>
      {state && (
        <p role="status" className={`text-sm font-semibold ${state.ok ? "text-accent" : "text-warn-text"}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
