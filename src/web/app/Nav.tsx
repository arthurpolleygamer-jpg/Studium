import { useEffect, useState } from 'react';
import type { TodayResponse } from '../../shared/api';
import { load } from './data';
import { Link } from '../shared/router';
import { Logo } from './icons';

// Só entram aqui rotas que EXISTEM (sem botão morto). Ranking ficou fora do início por decisão de produto (privacidade).
const ITEMS = [
  { to: '/hoje', label: 'Hoje', match: (p: string) => p === '/' || p === '/hoje',
    icon: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /></> },
  { to: '/trilha', label: 'Trilha', match: (p: string) => p === '/trilha' || p === '/materias' || p.startsWith('/disciplina/'),
    icon: <><circle cx="6" cy="18" r="2" /><circle cx="12" cy="8" r="2" /><circle cx="19" cy="14" r="2" /><path d="M7.4 16.6l3.3-6.8M13.8 9.2l3.9 3.6" /></> },
  { to: '/revisar', label: 'Revisar', match: (p: string) => p === '/revisar',
    icon: <path d="M20 11a8 8 0 0 0-14.5-4M4 13a8 8 0 0 0 14.5 4M20 4v5h-5M4 20v-5h5" /> },
  { to: '/simulados', label: 'Simulados', match: (p: string) => p === '/simulados',
    icon: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 2.5h6v3H9zM9 11l1.5 1.5L13 10M9 16.5h6" /></> },
  { to: '/perfil', label: 'Perfil', match: (p: string) => p === '/perfil' || p.startsWith('/perfil/'),
    icon: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></> },
];

/** Barra inferior no celular e menu lateral no desktop (mesmo markup; o CSS decide). */
export function Nav({ path, goalName }: { path: string; goalName: string }) {
  // Pendências de revisão (badge): vêm do servidor a cada troca de tela; se falhar, simplesmente não mostra o número.
  const [today, setToday] = useState<TodayResponse | null>(null); const due = today?.reviewsDue ?? 0; const exam = today?.goal.daysUntilExam ?? null;
  useEffect(() => { load<TodayResponse>('/api/today').then(setToday).catch(() => setToday(null)); }, [path]);
  const at = ITEMS.findIndex((i) => i.match(path));
  return (
    <nav className="nav" aria-label="Navegação principal">
      <div className="nav-brand"><Logo size={36} /><span className="wordmark">STUDIUM</span></div>
      <div className="nav-items">
      {at >= 0 ? <span className={`nav-mark at-${at}`} aria-hidden="true" /> : null}
      {ITEMS.map((i) => {
        const on = i.match(path);
        return (
          <Link key={i.to} to={i.to} className={on ? 'nav-item on' : 'nav-item'} aria-current={on ? 'page' : undefined}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{i.icon}</svg>
            <span>{i.label}</span>
            {i.to === '/revisar' && due > 0 ? <span className="badge" role="img" aria-label={`${due} pendentes`}>{due}</span> : null}
          </Link>
        );
      })}
      </div>
      {exam !== null ? <div className="nav-exam"><div className="eyebrow muted">{goalName}</div><div className="nav-days">{exam === 0 ? 'É hoje' : `${exam} ${exam === 1 ? 'dia' : 'dias'}`}</div><div className="muted small">{exam === 0 ? 'Boa prova!' : 'para a prova'}</div></div> : null}
    </nav>
  );
}
