"use client";

import { useEffect, useState, useTransition } from "react";
import { avisar } from "@/components/Avisos";
import { removerInscricao, salvarInscricao, testarAviso } from "./actions";

type Estado = "carregando" | "sem-suporte" | "instalar" | "negado" | "desligado" | "ligado";

function chaveBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const b = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

function aparelho() {
  const ua = navigator.userAgent;
  const so = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Outro";
  const nav = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) && !/Edg\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "navegador";
  const app = (window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone) ? "app instalado" : nav;
  return `${so} · ${app}`;
}

/** Liga ou desliga as notificações neste aparelho (Web Push). */
export function Notificacoes({ chavePublica }: { chavePublica: string | null }) {
  const [estado, setEstado] = useState<Estado>("carregando");
  const [pendente, start] = useTransition();

  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad/.test(navigator.userAgent);
      const instalado = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setEstado(ios && !instalado ? "instalar" : "sem-suporte");
        return;
      }
      if (Notification.permission === "denied") return setEstado("negado");
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      setEstado(sub ? "ligado" : "desligado");
    })().catch(() => setEstado("sem-suporte"));
  }, []);

  const ligar = () =>
    start(async () => {
      if (!chavePublica) return void avisar("Faltam as chaves de notificação na Vercel (VAPID).");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setEstado(perm === "denied" ? "negado" : "desligado");
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveBytes(chavePublica) });
      const r = await salvarInscricao(sub.toJSON(), aparelho());
      if (r?.ok) {
        setEstado("ligado");
        avisar(r.message);
      } else avisar(r?.message ?? "Não foi possível ligar");
    });

  const desligar = () =>
    start(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removerInscricao(sub.endpoint);
        await sub.unsubscribe();
      }
      setEstado("desligado");
      avisar("Notificações desligadas neste aparelho");
    });

  const testar = () =>
    start(async () => {
      const r = await testarAviso();
      avisar(r?.message ?? "");
    });

  if (estado === "carregando") return <p className="hint">Verificando este aparelho…</p>;
  if (estado === "instalar")
    return (
      <p className="rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn-text">
        No iPhone, as notificações só funcionam com o app instalado: no Safari, toque em Compartilhar → <strong>Adicionar à Tela de Início</strong>, abra o Marcha pelo ícone e volte a esta tela.
      </p>
    );
  if (estado === "sem-suporte") return <p className="hint">Este navegador não recebe notificações. No iPhone, use o app instalado na tela de início (iOS 16.4 ou mais novo).</p>;
  if (estado === "negado")
    return <p className="rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn-text">As notificações foram bloqueadas. Libere em Ajustes do aparelho → Notificações → Marcha e recarregue esta tela.</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {estado === "ligado" ? (
        <>
          <span className="chip" aria-current="true">
            Ligadas neste aparelho
          </span>
          <button onClick={testar} disabled={pendente} aria-busy={pendente} className="btn">
            Enviar teste
          </button>
          <button onClick={desligar} disabled={pendente} className="btn btn-ghost">
            Desligar
          </button>
        </>
      ) : (
        <button onClick={ligar} disabled={pendente} aria-busy={pendente} className="btn btn-primary">
          Ligar notificações neste aparelho
        </button>
      )}
    </div>
  );
}
