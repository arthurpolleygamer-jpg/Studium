import { useEffect, useRef, useState } from 'react';
import type { AdminMe } from '../../shared/api';
import { ApiError, get, post } from './api';
import { ROLE_LABEL } from './labels';
import { ChangePassword } from './pages/ChangePassword';
import { AuditBackups } from './pages/AuditBackups';
import { ContentList } from './pages/ContentList';
import { Dashboard } from './pages/Dashboard';
import { ImportExport } from './pages/ImportExport';
import { AiDrafts } from './pages/AiDrafts';
import { LegalSources } from './pages/LegalSources';
import { Analytics } from './pages/Analytics';
import { ExamEditor } from './pages/ExamEditor';
import { LessonEditor } from './pages/LessonEditor';
import { QuestionReports } from './pages/QuestionReports';
import { SESSION_LOST } from '../shared/http';
import { DictionaryPage } from './pages/DictionaryPage';
import { MaterialReview } from './pages/MaterialReview';
import { Materials } from './pages/Materials';
import { PackageDetail } from './pages/PackageDetail';
import { Packages } from './pages/Packages';
import { Login } from './pages/Login';
import { QuestionEditor } from './pages/QuestionEditor';
import { Reports } from './pages/Reports';
import { RevisionDetail } from './pages/RevisionDetail';
import { RevisionList } from './pages/RevisionList';
import { Users } from './pages/Users';
import { Link, matchPath, navigate, useLocationPath } from './router';
import { SessionProvider } from './session';
import { Banner, Button, Loading } from './ui';

type State = { kind: 'loading' } | { kind: 'anon' } | { kind: 'change-password' } | { kind: 'forbidden'; name: string } | { kind: 'ready'; me: AdminMe };

function Route({ path, me }: { path: string; me: AdminMe }) {
  const can = (p: string) => me.permissions.includes(p);
  let m: Record<string, string> | null;
  if (path === '/admin' || path === '/admin/') return can('reports:read') ? <Dashboard /> : <RevisionList />;
  if (path === '/admin/revisoes') return <RevisionList />;
  if ((m = matchPath('/admin/revisoes/:id', path)) && Number.isInteger(Number(m['id']))) return <RevisionDetail id={Number(m['id'])} />;
  if (path === '/admin/importar') return can('import:run') || can('export:run') ? <ImportExport /> : <Banner kind="error">Sem permissão.</Banner>;
  if (path === '/admin/materiais') return can('content:read') ? <Materials /> : <Banner kind="error">Sem permissão.</Banner>;
  if ((m = matchPath('/admin/materiais/:id', path)) && Number.isInteger(Number(m['id']))) return can('content:read') ? <MaterialReview key={m['id']} id={Number(m['id'])} /> : <Banner kind="error">Sem permissão.</Banner>;
  if (path === '/admin/pacotes') return can('import:run') || can('content:review') ? <Packages /> : <Banner kind="error">Sem permissão.</Banner>;
  if ((m = matchPath('/admin/pacotes/:id', path)) && Number.isInteger(Number(m['id']))) return can('import:run') || can('content:review') ? <PackageDetail key={m['id']} id={Number(m['id'])} /> : <Banner kind="error">Sem permissão.</Banner>;
  if (path === '/admin/dicionario') return can('content:read') ? <DictionaryPage /> : <Banner kind="error">Sem permissão.</Banner>;
  if (path === '/admin/avisos') return can('content:read') ? <QuestionReports canResolve={can('content:draft')} /> : <Banner kind="error">Sem permissão.</Banner>;
  if (path === '/admin/relatorios') return can('reports:read') ? <Reports /> : <Banner kind="error">Sem permissão.</Banner>;
  if (path === '/admin/indicadores') return can('analytics:read') ? <Analytics /> : <Banner kind="error">Sem permissão.</Banner>;
  if (path === '/admin/ia') return can('ai:generate') ? <AiDrafts /> : <Banner kind="error">Sem permissão.</Banner>;
  if (path === '/admin/fontes-legais') return can('content:read') ? <LegalSources /> : <Banner kind="error">Sem permissão.</Banner>;
  if (path === '/admin/equipe') return can('users:read') ? <Users /> : <Banner kind="error">Sem permissão.</Banner>;
  if (path === '/admin/auditoria') return can('audit:read') || can('backup:create') ? <AuditBackups /> : <Banner kind="error">Sem permissão.</Banner>;
  if (path === '/admin/conteudo') return <ContentList />;
  if (path === '/admin/aulas/nova') return can('content:draft') ? <LessonEditor revisionId={null} /> : <Banner kind="error">Você não pode criar conteúdo.</Banner>;
  if ((m = matchPath('/admin/aulas/:id/editar', path)) && Number.isInteger(Number(m['id']))) return <LessonEditor key={m['id']} revisionId={Number(m['id'])} />;
  if (path === '/admin/questoes/nova') return can('content:draft') ? <QuestionEditor revisionId={null} /> : <Banner kind="error">Você não pode criar conteúdo.</Banner>;
  if ((m = matchPath('/admin/questoes/:id/editar', path)) && Number.isInteger(Number(m['id']))) return <QuestionEditor key={m['id']} revisionId={Number(m['id'])} />;
  if (path === '/admin/simulados/novo') return can('content:draft') && me.user.role !== 'teacher' ? <ExamEditor revisionId={null} /> : <Banner kind="error">Você não pode criar simulados.</Banner>;
  if ((m = matchPath('/admin/simulados/:id/editar', path)) && Number.isInteger(Number(m['id']))) return <ExamEditor key={m['id']} revisionId={Number(m['id'])} />;
  return <><h1>Página não encontrada</h1><Link to="/admin">Voltar ao painel</Link></>;
}

export function AdminApp() {
  const [st, setSt] = useState<State>({ kind: 'loading' });
  const path = useLocationPath();
  async function boot() {
    try {
      const auth = await get<{ user: { mustChangePassword: boolean; name: string } }>('/api/auth/me');
      if (auth.user.mustChangePassword) { setSt({ kind: 'change-password' }); return; }
      setSt({ kind: 'ready', me: await get<AdminMe>('/api/admin/me') });
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) setSt({ kind: 'forbidden', name: '' });
      else setSt({ kind: 'anon' });
    }
  }
  useEffect(() => {
    if (!document.querySelector('link[data-admin-css]')) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/admin.css'; l.setAttribute('data-admin-css', '1'); document.head.appendChild(l);
    }
    document.title = 'STUDIUM · Painel';
    void boot();
    const lost = () => setSt((s) => (s.kind === 'ready' ? { kind: 'anon' } : s)); window.addEventListener(SESSION_LOST, lost); return () => window.removeEventListener(SESSION_LOST, lost);
  }, []);
  const logout = () => { void post('/api/auth/logout').finally(() => { setSt({ kind: 'anon' }); navigate('/admin'); }); };

  if (st.kind === 'loading') return <Loading />;
  if (st.kind === 'anon') return <Login onDone={() => void boot()} />;
  if (st.kind === 'change-password') return <ChangePassword onDone={() => void boot()} onLogout={logout} />;
  if (st.kind === 'forbidden') return (
    <main className="center-card"><h1 className="brand">Sem acesso</h1><p className="muted">Esta conta não tem acesso ao painel da equipe.</p><Button onClick={logout}>Sair</Button></main>
  );
  const { me } = st; const can = (p: string) => me.permissions.includes(p);
  const draft = can('content:draft');
  const groups: { title: string; items: [string, string, boolean][] }[] = [
    { title: 'Trabalho', items: [['/admin', 'Painel', can('reports:read')], ['/admin/revisoes', 'Revisões', can('content:read')], ['/admin/avisos', 'Avisos dos alunos', can('content:read')], ['/admin/conteudo', 'Conteúdo publicado', can('content:read')]] },
    { title: 'Criar', items: [['/admin/questoes/nova', 'Nova questão', draft], ['/admin/aulas/nova', 'Nova aula', draft], ['/admin/simulados/novo', 'Novo simulado', draft && me.user.role !== 'teacher'], ['/admin/pacotes', 'Pacotes', can('import:run') || can('content:review')], ['/admin/materiais', 'Materiais', can('content:read')], ['/admin/dicionario', 'Dicionário curricular', can('content:read')], ['/admin/importar', 'Importar / exportar', can('import:run') || can('export:run')], ['/admin/ia', 'Gerar com IA', can('ai:generate')]] },
    { title: 'Acompanhar', items: [['/admin/relatorios', 'Relatórios', can('reports:read')], ['/admin/indicadores', 'Indicadores de uso', can('analytics:read')], ['/admin/fontes-legais', 'Fontes legais', can('content:read')]] },
    { title: 'Administração', items: [['/admin/equipe', 'Equipe', can('users:read')], ['/admin/auditoria', 'Auditoria e backups', can('audit:read') || can('backup:create')]] },
  ];
  return <SessionProvider value={{ me, logout }}><Shell path={path} me={me} logout={logout} groups={groups.map((g) => ({ ...g, items: g.items.filter((x) => x[2]) })).filter((g) => g.items.length > 0)} /></SessionProvider>;
}

/** Item do menu de uma tela: revisão aberta e editores de rascunho pertencem a "Revisões". */
export function sectionOf(path: string): string {
  if (/^\/admin\/pacotes\/\d+/.test(path)) return '/admin/pacotes';
  if (/^\/admin\/materiais\/\d+/.test(path)) return '/admin/materiais';
  return /^\/admin\/(revisoes|questoes|aulas|simulados)\/\d+/.test(path) ? '/admin/revisoes' : path.replace(/(.)\/$/, '$1');
}

function Shell({ path, me, logout, groups }: { path: string; me: AdminMe; logout: () => void; groups: { title: string; items: [string, string, boolean][] }[] }) {
  const [open, setOpen] = useState(false); const main = useRef<HTMLElement | null>(null); const first = useRef(true); const here = sectionOf(path);
  const label = groups.flatMap((g) => g.items).find(([to]) => to === here)?.[1];
  useEffect(() => {
    document.title = label ? `${label} · STUDIUM Painel` : 'STUDIUM · Painel'; setOpen(false);
    if (first.current) { first.current = false; return; }
    main.current?.focus({ preventScroll: true }); // tela nova: leitor de tela e teclado começam no conteúdo, não no menu
  }, [path]);
  return (
    <div className="shell">
      <a className="skip" href="#conteudo" onClick={(e: { preventDefault(): void }) => { e.preventDefault(); main.current?.focus(); }}>Pular para o conteúdo</a>
      <header className={`side ${open ? 'open' : ''}`}>
        <div className="side-top"><div className="brand">STUDIUM <span>Painel</span></div>
          <button type="button" className="btn menu-btn" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>{open ? 'Fechar' : 'Menu'}</button></div>
        <div id="menu" className="menu">
          <nav aria-label="Principal">
            {groups.map((g) => <div key={g.title} className="nav-group" role="group" aria-label={g.title}><span className="nav-title" aria-hidden="true">{g.title}</span>
              {g.items.map(([to, l]) => <Link key={to} to={to} className={`navlink ${here === to ? 'on' : ''}`} aria-current={here === to ? 'page' : undefined}>{l}</Link>)}</div>)}
          </nav>
          <div className="who"><div><strong>{me.user.name}</strong><span className="muted">{ROLE_LABEL[me.user.role]}</span></div><Button onClick={logout}>Sair</Button></div>
        </div>
      </header>
      <main className="content" id="conteudo" tabIndex={-1} ref={main}><Route path={path} me={me} /></main>
    </div>
  );
}
export default AdminApp;
