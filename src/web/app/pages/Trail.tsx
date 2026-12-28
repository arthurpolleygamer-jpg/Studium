import { Bar } from '../Bar';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TrailResponse, TrailTopic } from '../../../shared/api';
import { useData } from '../data';
import { byUnit, type UnitGroup } from '../units';
import { Link } from '../../shared/router';
import { Tabs } from '../a11y';
import { Arc, Check, Chevron, Lock } from '../icons';
import { Banner, Loading } from '../../shared/ui';

const STATUS_LABEL: Record<TrailTopic['status'], string> = { locked: 'Bloqueado', available: 'Disponível', in_progress: 'Em progresso', mastered: 'Concluído' };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const STEP = 100; // distância vertical entre nós
const X = [52, 214]; // zigue-zague; cabe em 262 px (celular de 320)
const pos = (i: number) => ({ x: X[i % 2] ?? 52, y: 50 + i * STEP });

function Node({ topic, here }: { topic: TrailTopic; here: boolean }) {
  const { status } = topic;
  if (status === 'mastered' && topic.fading) return <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="32" fill="none" stroke="rgba(255,194,75,.15)" strokeWidth="2" /><circle cx="36" cy="36" r="26" fill="#6B5A3A" /><path d="M27 37l7 7 12-14" fill="none" stroke="#0E1024" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  if (status === 'mastered') return <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="32" fill="none" stroke="rgba(255,194,75,.35)" strokeWidth="2" /><circle cx="36" cy="36" r="26" fill="#FFC24B" /><path d="M27 37l7 7 12-14" fill="none" stroke="#0E1024" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  if (status === 'locked') return <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="26" fill="#171A33" stroke="#2C3160" strokeWidth="2" strokeDasharray="4 5" /><rect x="30" y="35" width="12" height="9" rx="2" fill="none" stroke="#6E74A6" strokeWidth="2" /><path d="M32 35v-3a4 4 0 0 1 8 0v3" fill="none" stroke="#6E74A6" strokeWidth="2" /></svg>;
  const star = <polygon points="36,23 39,32 49,33 41.5,39 44,49 36,44 28,49 30.5,39 23,33 33,32" fill="#fff" />;
  const halo = (r: number) => <circle className={here ? 'pulse' : undefined} cx="36" cy="36" r={r} fill="rgba(106,90,249,.35)" />;
  if (status === 'in_progress') return <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">{here ? halo(41) : null}<Arc pct={topic.totalLessons ? (topic.completedLessons / topic.totalLessons) * 100 : 0} />{star}</svg>;
  return <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">{halo(34)}<circle cx="36" cy="36" r="26" fill="#6A5AF9" />{star}</svg>;
}

function Map({ topics, selected, currentId, onSelect }: { topics: TrailTopic[]; selected: number | null; currentId: number | null; onSelect: (id: number) => void }) {
  const h = 50 + (topics.length - 1) * STEP + 70;
  return (
    <div className="map" style={{ height: h }}>
      <svg width="350" height={h} viewBox={`0 0 350 ${h}`} className="map-lines" aria-hidden="true">
        {topics.slice(1).map((t, k) => {
          const a = pos(k), b = pos(k + 1); const lit = topics[k]?.status === 'mastered';
          return <path key={t.id} d={`M${a.x} ${a.y} C ${a.x} ${a.y + 75}, ${b.x} ${b.y - 25}, ${b.x} ${b.y}`} fill="none" stroke={lit ? '#FFC24B' : '#2C3160'} strokeWidth="3" strokeLinecap="round" strokeDasharray={lit ? undefined : '2 8'} />;
        })}
      </svg>
      {topics.map((t, i) => {
        const { x, y } = pos(i); const left = i % 2 === 0; const here = t.id === currentId;
        return (
          <div key={t.id}>
            <button type="button" className={`node${selected === t.id ? ' sel' : ''}`} style={{ left: x - 36, top: y - 36 }} aria-pressed={selected === t.id}
              aria-label={`${t.name}, ${STATUS_LABEL[t.status].toLowerCase()}${t.fading ? ', precisa de revisão' : ''}${here ? ', você está aqui' : ''}`} onClick={() => onSelect(t.id)}><Node topic={t} here={here} /></button>
            <div className={`node-label ${left ? 'to-right' : 'to-left'}`} style={left ? { left: x + 48, right: 0, width: 'auto', top: y - 22 } : { left: 0, top: y - 22, width: x - 48 }}>
              {here ? <span className="here">Você está aqui</span> : null}
              <div className={`node-name${t.status === 'locked' ? ' muted' : ''}`}>{t.name}</div>
              <div className={`node-sub${t.status === 'mastered' ? ' amber' : ''}`}>{t.status === 'mastered' ? (t.fading ? 'Revise para reacender' : 'Concluído') : `${t.completedLessons} de ${plural(t.totalLessons, 'lição', 'lições')}`}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Detail({ topic, all, follow }: { topic: TrailTopic; all: TrailTopic[]; /** Rola até o cartão quando o aluno toca num tópico (celular). */ follow: boolean }) {
  const box = useRef<HTMLElement | null>(null);
  useEffect(() => { if (follow) box.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); }, []);
  // Só o que ainda falta: com vários pré-requisitos, citar os já concluídos confundiria.
  const missing = topic.prerequisites.filter((p) => all.find((t) => t.id === p.id)?.status !== 'mastered').map((p) => `“${p.name}”`);
  const nextLesson = topic.status === 'locked' ? undefined : topic.lessons.find((l) => l.required && l.status === 'available') ?? topic.lessons.find((l) => l.status === 'available');
  const pct = topic.totalLessons ? Math.round((topic.completedLessons / topic.totalLessons) * 100) : 0;
  return (
    <section ref={box} className="card detail" aria-label={`Tópico: ${topic.name}`}>
      <div className="eyebrow violet">{STATUS_LABEL[topic.status]}</div>
      <h3 className="card-title">{topic.name}</h3>
      {topic.description ? <p className="muted small">{topic.description}</p> : null}
      {topic.status === 'locked' ? <Banner kind="info">{missing.length ? `Conclua ${new Intl.ListFormat('pt-BR').format(missing)} para liberar este tópico.` : 'Conclua o tópico anterior para liberar este.'}</Banner> : null}
      {topic.fading ? <><Banner kind="info">Há questões deste tópico para revisar. A estrela volta a brilhar depois da revisão.</Banner><Link to="/revisar" className="btn btn-primary btn-lg">Revisar agora</Link></> : null}
      {nextLesson ? <Link to={`/licao/${nextLesson.id}`} className="btn btn-primary btn-lg">{nextLesson.bestPercent === null ? 'Começar lição' : 'Continuar lição'}</Link> : null}
      <div className="muted small">{topic.completedLessons} de {plural(topic.totalLessons, 'lição concluída', 'lições concluídas')}</div>
      <div className="track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Progresso do tópico"><Bar pct={pct} /></div>
      <ol className="lessons">
        {topic.lessons.map((l) => (
          <li key={l.id} className={`lesson ${l.status}`}>
            <span className="lesson-dot" aria-hidden="true">{l.status === 'completed' ? <Check size={14} /> : l.status === 'locked' ? <Lock /> : null}</span>
            <span className="grow">{l.status === 'locked' ? <span className="strong">{l.title}</span> : <Link to={`/licao/${l.id}`} className="strong lesson-link">{l.title}</Link>}<br /><span className="muted small">{l.activity ? 'Atividade · ' : ''}{l.required ? '' : 'Opcional · '}{plural(l.questionCount, 'questão', 'questões')}{l.bestPercent !== null ? ` · melhor resultado ${l.bestPercent}%` : ''}</span></span>
            <span className="sr-only">{l.status === 'completed' ? 'concluída' : l.status === 'locked' ? 'bloqueada' : 'disponível'}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Tela larga: o cartão do tópico fica ao lado do mapa; no celular, logo abaixo da unidade tocada. */
function useWide(): boolean {
  const [q] = useState(() => window.matchMedia('(min-width:900px)')); const [wide, setWide] = useState(q.matches);
  useEffect(() => { const on = () => setWide(q.matches); q.addEventListener('change', on); return () => q.removeEventListener('change', on); }, []);
  return wide;
}

function Unit({ unit, open, onToggle, children }: { unit: UnitGroup; open: boolean; onToggle: () => void; children: ReactNode }) {
  const n = unit.topics.filter((t) => t.status === 'mastered').length; const all = unit.topics.length;
  return (
    <section className={open ? 'unit open' : 'unit'} aria-label={unit.name ?? 'Outros tópicos'}>
      <h2 className="unit-title"><button type="button" className="unit-head" aria-expanded={open} onClick={onToggle}>
        <span className="grow"><span className="unit-name">{unit.name ?? 'Outros tópicos'}</span><span className={n === all ? 'unit-sub amber' : 'unit-sub'}>{n === all ? 'Unidade concluída' : `${n} de ${all} ${all === 1 ? 'tópico concluído' : 'tópicos concluídos'}`}</span></span>
        <Chevron /></button></h2>
      {open ? <div className="unit-body fade">{children}</div> : null}
    </section>
  );
}

const OPEN_ALL_UP_TO = 3; // matéria curta: tudo à vista. Longa: só a unidade atual aberta, para dar visão geral.

export function Trail() {
  const { data: t, failed } = useData<TrailResponse>('/api/trail'); const wide = useWide();
  const [asked] = useState(() => new URLSearchParams(location.search).get('disciplina'));
  const [slug, setSlug] = useState<string | null>(null); const [sel, setSel] = useState<number | null>(null); const [toggled, setToggled] = useState<Record<string, boolean>>({});
  if (!t) return failed ? <Banner kind="error">Não foi possível carregar a trilha. Tente recarregar a página.</Banner> : <Loading />;
  if (t.subjects.length === 0) return <><h1 className="title">Trilha {t.goal.name}</h1><Banner kind="info">Ainda não há conteúdo publicado para este objetivo.</Banner></>;
  const subject = t.subjects.find((s) => s.slug === (slug ?? asked)) ?? t.subjects.find((s) => s.name === t.next?.subjectName) ?? t.subjects[0];
  if (!subject) return null;
  const mastered = subject.topics.filter((x) => x.status === 'mastered').length;
  const currentId = t.next && t.next.subjectName === subject.name ? subject.topics.find((x) => x.name === t.next!.topicName)?.id ?? null : null;
  const topic = subject.topics.find((x) => x.id === sel) ?? subject.topics.find((x) => x.id === currentId) ?? subject.topics[0];
  const units = byUnit(subject.topics);
  const isOpen = (u: UnitGroup) => toggled[`${subject.slug}/${u.key}`] ?? (units.length <= OPEN_ALL_UP_TO || u.topics.some((x) => x.id === topic?.id));
  /** Escolher um tópico não fecha nada: unidade sumindo acima do dedo faria a tela pular. */
  const choose = (id: number) => { setToggled((x) => ({ ...Object.fromEntries(units.filter(isOpen).map((u) => [`${subject.slug}/${u.key}`, true])), ...x })); setSel(id); };
  const detail = topic ? <Detail key={topic.id} topic={topic} all={t.subjects.flatMap((s) => s.topics)} follow={!wide && sel !== null} /> : null;
  return (
    <>
      <header className="head"><h1 className="title">Trilha {t.goal.name}</h1><Link to="/materias" className="small subject-link">Todas as matérias</Link></header>
      <Tabs id="disciplina" label="Matérias" listClass="subjects" tabClass="subject" value={subject.slug} items={t.subjects.map((s) => ({ value: s.slug, label: s.name }))} onChange={(v) => { setSlug(v); setSel(null); }} />
      <div key={subject.id} className="panel fade" role="tabpanel" id="disciplina-panel" aria-labelledby={`disciplina-tab-${subject.slug}`}>
      <div className="stars">
        <div className="row small muted"><span>{mastered} de {subject.topics.length} {subject.topics.length === 1 ? 'estrela acesa' : 'estrelas acesas'}</span><span className="grow" /><Link to={`/disciplina/${subject.slug}`} className="small subject-link" aria-label={`Ver resumo de ${subject.name}`}>Ver resumo</Link></div>
        <div className="track amber" role="progressbar" aria-valuemin={0} aria-valuemax={subject.topics.length} aria-valuenow={mastered} aria-label="Tópicos concluídos"><Bar pct={(mastered / subject.topics.length) * 100} /></div>
      </div>
      <div className="trail-cols">
        <div className="units">{units.map((u) => { const open = isOpen(u); return (
          <Unit key={u.key} unit={u} open={open} onToggle={() => setToggled((x) => ({ ...x, [`${subject.slug}/${u.key}`]: !open }))}>
            <Map topics={u.topics} selected={topic?.id ?? null} currentId={currentId} onSelect={choose} />
            {!wide && u.topics.some((x) => x.id === topic?.id) ? detail : null}
          </Unit>); })}</div>
        {wide ? detail : null}
      </div>
      </div>
    </>
  );
}
