import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AuthResponse, UserGoal } from '../../shared/api';
import { ApiError, SESSION_LOST, get, post } from '../shared/http';
import { Link, navigate, useLocationPath } from '../shared/router';
import { Banner, Button, Loading } from '../shared/ui';
import { Auth } from './pages/Auth';
import { Welcome } from './pages/Welcome';
import { Onboarding } from './pages/Onboarding';
import { Today } from './pages/Today';
import { Trail } from './pages/Trail';
import { Review } from './pages/Review';
import { Profile } from './pages/Profile';
import { Stats } from './pages/Stats';
import { Settings } from './pages/Settings';
import { Plan } from './pages/Plan';
import { AboutAi } from './pages/AboutAi';
import { DeleteAccount } from './pages/DeleteAccount';
import { Subject } from './pages/Subject';
import { Subjects } from './pages/Subjects';
import { ErrorBoundary } from '../shared/ErrorBoundary';
import { Exams } from './pages/Exams';
import { ExamRun } from './pages/ExamRun';
import { Nav } from './Nav';
import { OfflineBar } from './pwa';
import { navKind, titleFor } from './a11y';
import { LessonIntro, LessonSummary } from './pages/Lesson';
import { Quiz } from './pages/Quiz';
import type { AppState } from './session';

function Routes({ path, goal, name, staff, timezone, onChanged, onLogout, onDeleted }: { staff: boolean; onDeleted: () => void; path: string; goal: UserGoal; name: string; timezone: string; onChanged: () => void; onLogout: () => void }) {
  if (path === '/' || path === '/hoje') return <Today name={name} timezone={timezone} goalName={goal.goal.name} />;
  if (path === '/trilha') return <Trail />;
  if (path === '/materias') return <Subjects />;
  const sm = /^\/disciplina\/([a-z0-9-]+)$/.exec(path); if (sm?.[1]) return <Subject slug={sm[1]} />;
  if (path === '/revisar') return <Review />;
  if (path === '/perfil') return <Profile name={name} goal={goal} />;
  if (path === '/perfil/estatisticas') return <Stats />;
  if (path === '/simulados') return <Exams />;
  if (path === '/perfil/plano') return <Plan timezone={timezone} />;
  if (path === '/perfil/sobre-ia') return <AboutAi />;
  if (path === '/perfil/excluir-conta') return <DeleteAccount staff={staff} onDeleted={onDeleted} />;
  if (path === '/perfil/configuracoes') return <Settings name={name} goal={goal} timezone={timezone} onChanged={onChanged} onLogout={onLogout} />;
  return <><h1>Página não encontrada</h1><p className="lead">Esse endereço não existe.</p><Link to="/" className="btn btn-primary">Ir para Hoje</Link></>;
}

export const App = () => <><OfflineBar /><Screens /></>;

function Screens() {
  const [st, setSt] = useState<AppState>({ kind: 'loading' });
  const [entry, setEntry] = useState<'welcome' | 'login' | 'register'>('welcome');
  const [notice, setNotice] = useState<string | null>(null);
  const path = useLocationPath();

  async function boot() {
    try {
      const { user } = await get<AuthResponse>('/api/auth/me');
      if (user.mustChangePassword) { setSt({ kind: 'staff-password', user }); return; }
      const { goal } = await get<{ goal: UserGoal | null }>('/api/me/goal');
      setSt(goal ? { kind: 'ready', user, goal } : { kind: 'onboarding', user });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setSt({ kind: 'anon' });
      else setSt({ kind: 'error', message: e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.' }); // sem conexão / erro do servidor: NÃO finge que a sessão acabou
    }
  }
  useEffect(() => {
    if (!document.querySelector('link[data-app-css]')) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/app.css'; l.setAttribute('data-app-css', '1'); document.head.appendChild(l);
    }
    void boot();
  }, []);
  const from = useRef(path);
  useLayoutEffect(() => { document.documentElement.dataset['nav'] = navKind(from.current, path); from.current = path; }, [path]); // antes da pintura: define a animação da tela que entra
  // Troca de tela: atualiza o título e leva o foco ao conteúdo (o leitor de tela anuncia; o teclado continua dali).
  const last = useRef({ kind: st.kind as string, path });
  useEffect(() => {
    document.title = st.kind === 'ready' ? titleFor(path)
      : st.kind === 'anon' && entry !== 'welcome' ? `${entry === 'login' ? 'Entrar' : 'Criar conta'} · STUDIUM`
      : st.kind === 'onboarding' ? 'Seu objetivo · STUDIUM' : 'STUDIUM';
    const before = last.current; last.current = { kind: st.kind, path };
    if (before.kind === 'loading' || st.kind === 'loading') return; // primeira carga: não rouba o foco
    const lost = !document.activeElement || document.activeElement === document.body;
    if (before.path === path && before.kind === st.kind && !lost) return; // ex.: alternar Entrar/Criar conta mantém o foco na aba
    const main = document.querySelector('main'); if (main) { main.tabIndex = -1; main.focus({ preventScroll: true }); }
  }, [st.kind, entry, path]);
  // Sessão encerrada durante o uso: vai para o login, com aviso, e volta à mesma tela depois de entrar.
  const leaving = useRef(false);
  useEffect(() => {
    const lost = () => { if (leaving.current || last.current.kind !== 'ready') return; setEntry('login'); setNotice('Sua sessão terminou. Entre de novo para continuar de onde parou.'); setSt({ kind: 'anon' }); };
    window.addEventListener(SESSION_LOST, lost); return () => window.removeEventListener(SESSION_LOST, lost);
  }, []);
  const logout = () => { leaving.current = true; void post('/api/auth/logout').finally(() => { leaving.current = false; setEntry('welcome'); setSt({ kind: 'anon' }); navigate('/'); }); };

  if (st.kind === 'loading') return <main className="page"><Loading /></main>;
  if (st.kind === 'error') return <main className="screen"><h1 className="title">STUDIUM</h1><Banner kind="error">{st.message}</Banner><Button kind="primary" onClick={() => { setSt({ kind: 'loading' }); void boot(); }}>Tentar de novo</Button></main>;
  if (st.kind === 'anon') {
    return entry === 'welcome'
      ? <Welcome notice={notice} onStart={() => { setNotice(null); setEntry('register'); }} onLogin={() => { setNotice(null); setEntry('login'); }} />
      : <Auth notice={notice} mode={entry} onMode={setEntry} onBack={() => { setNotice(null); setEntry('welcome'); }} onDone={() => { setNotice(null); void boot(); }} />;
  }
  if (st.kind === 'staff-password') return (
    <main className="screen"><h1 className="title">STUDIUM</h1><p className="lead">Sua conta da equipe precisa trocar a senha temporária antes de continuar.</p>
      <a className="btn btn-primary btn-lg" href="/admin">Ir para o painel</a> <Button onClick={logout}>Sair</Button></main>
  );
  if (st.kind === 'onboarding') return <Onboarding name={st.user.name} onDone={() => void boot()} />;
  // Lição em tela cheia (foco): sem menu.
  const lm = /^\/licao\/([1-9]\d{0,9})(\/(questoes|resumo))?$/.exec(path);
  if (lm) {
    const id = Number(lm[1]);
    return <ErrorBoundary key={path} home="/hoje">{lm[3] === 'questoes' ? <Quiz lessonId={id} name={st.user.name} /> : lm[3] === 'resumo' ? <LessonSummary lessonId={id} /> : <LessonIntro lessonId={id} />}</ErrorBoundary>;
  }
  const em = /^\/simulados\/([1-9]\d{0,9})$/.exec(path);
  if (em) return <ErrorBoundary key={path} home="/simulados"><ExamRun attemptId={Number(em[1])} /></ErrorBoundary>;
  return (
    <div className="app">
      <a className="skip" href="#conteudo" onClick={(e: { preventDefault(): void }) => { e.preventDefault(); const m = document.getElementById('conteudo'); if (m) { m.tabIndex = -1; m.focus(); } }}>Pular para o conteúdo</a>
      <Nav path={path} goalName={st.goal.goal.name} />
      <main key={path} id="conteudo" className={path === '/' || path === '/hoje' || path === '/trilha' ? 'page wide' : 'page'}><ErrorBoundary key={path} nested home="/hoje"><Routes path={path} goal={st.goal} name={st.user.name} staff={st.user.role !== 'student'} onDeleted={() => { setEntry('welcome'); setNotice('Sua conta foi excluída.'); setSt({ kind: 'anon' }); navigate('/'); }} timezone={st.user.timezone} onChanged={() => void boot()} onLogout={logout} /></ErrorBoundary>
      </main>
    </div>
  );
}
export default App;
