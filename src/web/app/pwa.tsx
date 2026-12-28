import { useEffect, useState } from 'react';

interface InstallEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let deferred: InstallEvent | null = null; const listeners = new Set<() => void>(); const notify = () => listeners.forEach((f) => f());

/** Chamar uma vez, na carga: o navegador dispara o convite cedo, antes de qualquer tela pedir. */
export function setupPwa(): void {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallEvent; notify(); });
  window.addEventListener('appinstalled', () => { deferred = null; notify(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { /* sem ele, o app funciona igual; só não há página "sem internet" */ });
}
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** 'prompt' = dá para instalar por botão; 'ios' = só pelo menu do Safari; null = já instalado ou o navegador não permite. */
export function useInstall(): { mode: 'prompt' | 'ios' | null; install: () => Promise<void> } {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  const mode = standalone() ? null : deferred ? 'prompt' : isIos() ? 'ios' : null;
  return { mode, install: async () => { const e = deferred; if (!e) return; deferred = null; await e.prompt(); await e.userChoice; notify(); } };
}

/** Aviso fixo enquanto o aparelho estiver sem rede. */
export function OfflineBar() {
  const [off, setOff] = useState(!navigator.onLine);
  useEffect(() => { const f = () => setOff(!navigator.onLine); window.addEventListener('online', f); window.addEventListener('offline', f); return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f); }; }, []);
  return <div role="status" className={off ? 'offline-bar' : undefined}>{off ? 'Sem internet. Para responder questões, espere a conexão voltar.' : null}</div>;
}
