/** Marca e ícones do design aprovado (STUDIUM Design). Decorativos: aria-hidden, exceto a marca (role=img). */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" role="img" aria-label="STUDIUM">
      <rect width="44" height="44" rx="12" fill="#6A5AF9" />
      <path d="M11 31L20 22L26 27L34 13" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="11" cy="31" r="2.5" fill="#fff" /><circle cx="20" cy="22" r="2.5" fill="#fff" /><circle cx="26" cy="27" r="2.5" fill="#fff" /><circle cx="34" cy="13" r="3.5" fill="#FFC24B" />
    </svg>
  );
}
export const Wordmark = ({ size = 18 }: { size?: number }) => <span className="wordmark" style={{ fontSize: size }}>STUDIUM</span>;

export const Lock = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
export const Flame = ({ size = 16 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="#FF9F43" aria-hidden="true"><path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z" /></svg>;
export const Bolt = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="#0E1024" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></svg>;
export const Check = ({ color = '#0E1024', size = 16 }: { color?: string; size?: number }) => <svg className="check" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path pathLength="1" d="M5 12l5 5 9-10" /></svg>;
export const Back = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>;
export const Review = ({ color = '#5CC8FF' }: { color?: string }) => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.5-4M4 13a8 8 0 0 0 14.5 4M20 4v5h-5M4 20v-5h5" /></svg>;
export const Selected = () => <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#8E82FF" /><path d="M7 12.5l3.5 3.5 6.5-7" fill="none" stroke="#0E1024" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
export const GoalIcon = ({ slug }: { slug: string }) => slug === 'enem'
  ? <Logo size={44} />
  : <span className="goal-ico"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#A3A8CF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{slug === 'vestibulares' ? <><path d="M3 9l9-5 9 5-9 5z" /><path d="M7 11.5V16c0 1.5 2.2 3 5 3s5-1.5 5-3v-4.5" /></> : <path d="M4 20h16M6 20V10M18 20V10M12 20V10M3 10l9-6 9 6" />}</svg></span>;

/** Anel de progresso (meta do dia). `pct` 0–100. */
export function Ring({ pct, size = 72, label, onDark = false }: { pct: number; size?: number; label: string; onDark?: boolean }) {
  const r = 29; const c = 2 * Math.PI * r; const p = Math.max(0, Math.min(100, pct));
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" role="img" aria-label={label}>
      <circle cx="36" cy="36" r={r} fill="none" stroke={onDark ? 'rgba(255,255,255,.25)' : '#2C3160'} strokeWidth="8" />
      {p > 0 ? <circle className="arc" cx="36" cy="36" r={r} fill="none" stroke="#FFC24B" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(c * p) / 100} ${c}`} transform="rotate(-90 36 36)" /> : null}
      <text x="36" y="41" textAnchor="middle" fontFamily="Space Grotesk, sans-serif" fontWeight="700" fontSize="16" fill="#fff">{Math.round(p)}%</text>
    </svg>
  );
}
/** Arco de progresso de um tópico (0–100), em volta de um nó de raio `r` centrado em 36,36. */
export function Arc({ pct, r = 28 }: { pct: number; r?: number }) {
  const c = 2 * Math.PI * r; const p = Math.max(0, Math.min(100, pct));
  return <><circle cx="36" cy="36" r={r} fill="#171A33" stroke="#2C3160" strokeWidth="6" />{p > 0 ? <circle className="arc" cx="36" cy="36" r={r} fill="none" stroke="#8E82FF" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(c * p) / 100} ${c}`} transform="rotate(-90 36 36)" /> : null}</>;
}
/** Nó do tópico atual, no cartão "Continuar trilha": o anel enche a cada lição concluída. */
export const ProgressStar = ({ pct, size = 52 }: { pct: number; size?: number }) => <svg width={size} height={size} viewBox="0 0 72 72" aria-hidden="true"><Arc pct={pct} /><polygon points="36,26 38.5,33 46,34 40.5,38.5 42,46 36,42 30,46 31.5,38.5 26,34 33.5,33" fill="none" stroke="#8E82FF" strokeWidth="2" strokeLinejoin="round" /></svg>;
/** Patente: constelação que ganha uma estrela a cada degrau. */
const RANK_STARS: Record<string, number[][]> = { Aspirante: [[20, 20]], Explorador: [[10, 28], [30, 12]], Navegador: [[8, 30], [20, 18], [32, 24]], 'Cartógrafo': [[8, 30], [16, 20], [26, 26], [33, 12]], Mestre: [[6, 30], [14, 20], [22, 26], [28, 14], [35, 8]] };
export function RankIcon({ rank }: { rank: string }) {
  const pts = RANK_STARS[rank] ?? RANK_STARS['Aspirante']!;
  return <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#8E82FF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />{pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="3.5" fill={rank === 'Mestre' && i === pts.length - 1 ? '#FFC24B' : '#8E82FF'} />)}</svg>;
}
/** 12 brilhos que sobem quando uma estrela acende (decorativo). */
export const Sparks = () => <span className="sparks" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ left: `${8 + i * 7.6}%`, animationDelay: `${(i * 5) % 12 * 25}ms` }} />)}</span>;
export const Shield = ({ size = 16 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#5CC8FF" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /></svg>;
export const Alert = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FF6B7A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5v.1" /></svg>;
export const Close = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const BigStar = ({ size = 120 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="40" fill="rgba(106,90,249,.2)" /><circle cx="42" cy="42" r="30" fill="#6A5AF9" /><polygon points="42,27 45.5,37 56,38 48,45 50.5,56 42,50.5 33.5,56 36,45 28,38 38.5,37" fill="#fff" /></svg>;
export const GoldStar = () => <svg className="gold-star" width="200" height="180" viewBox="0 0 200 180" aria-hidden="true"><circle cx="100" cy="90" r="80" fill="rgba(255,194,75,.08)" /><circle cx="100" cy="90" r="58" fill="rgba(255,194,75,.14)" /><circle className="halo" cx="100" cy="90" r="58" fill="none" stroke="#FFC24B" strokeWidth="3" /><circle cx="24" cy="30" r="2" fill="#FFC24B" /><circle cx="176" cy="40" r="2.5" fill="#FFC24B" /><circle cx="170" cy="140" r="2" fill="#8E82FF" /><circle cx="30" cy="132" r="2.5" fill="#8E82FF" /><polygon className="star" points="100,48 111,76 141,79 118,99 125,129 100,113 75,129 82,99 59,79 89,76" fill="#FFC24B" stroke="#FFC24B" strokeWidth="6" strokeLinejoin="round" /></svg>;
export const Chevron = () => <svg className="chev" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>;
