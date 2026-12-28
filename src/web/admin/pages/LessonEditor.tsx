import { useEffect, useState } from 'react';
import { ApiError, get, post, put } from '../api';
import type { Scene } from '../../../shared/scene';
import { MediaPreview } from '../LessonPreview';
import { uploadAudio, uploadImage } from '../upload';
import { navigate } from '../router';
import { useUnsaved } from '../unsaved';
import { Markdown } from '../../shared/Markdown';
import { Banner, Button, Field, Loading, Select, TextArea, TextInput } from '../ui';
import type { RevisionDto } from './RevisionList';

type Kind = 'text' | 'example' | 'callout' | 'image' | 'audio' | 'animation';
interface Block { kind: Kind; body: string; mediaId: number | null; alt?: string; audio?: { title: string; audioId: number | null }; /** animação: o texto JSON em edição */ json?: string }
interface Form { topicId: string; title: string; summary: string; xpReward: string; blocks: Block[]; activity: boolean; /** questões reaproveitadas de outras lições: preservadas */ shared: number[] | null }
interface Structure { subjects: { name: string; topics: { id: number; name: string; unit: string }[] }[] }
const KIND_LABEL: Record<Kind, string> = { text: 'Texto', example: 'Exemplo', callout: 'Destaque', image: 'Imagem', audio: 'Áudio', animation: 'Animação' };
const EMPTY: Form = { topicId: '', title: '', summary: '', xpReward: '20', blocks: [{ kind: 'text', body: '', mediaId: null }], activity: false, shared: null };
const parseScene = (t: string | undefined): Scene | null => { try { const v = JSON.parse(t ?? '') as unknown; return v && typeof v === 'object' && Array.isArray((v as Scene).steps) ? (v as Scene) : null; } catch { return null; } };
const MODEL = JSON.stringify({ scene: 'grid', title: 'Partes de cem', controls: [{ name: 'p', label: 'Porcentagem', min: 0, max: 100, step: 1, value: 0 }], total: 100, columns: 10, filled: 'p', steps: [{ text: 'O quadro tem 100 casas.' }, { text: 'Pintar {p} casas é pintar {p}%.', values: { p: 25 } }, { text: 'Agora pinte 40%.', ask: { kind: 'set', control: 'p', value: 40 } }] }, null, 2);

export function toLessonPayload(f: Form) {
  return {
    topicId: Number(f.topicId) || null, title: f.title.trim(), summary: f.summary.trim(), xpReward: Number(f.xpReward),
    blocks: f.blocks.map((b) => ({ kind: b.kind, body: b.body, mediaId: b.kind === 'image' ? b.mediaId : null, ...(b.kind === 'audio' ? { data: b.audio ?? { title: '', audioId: null } } : b.kind === 'animation' ? { data: parseScene(b.json) ?? {} } : {}) })),
    ...(f.activity ? { role: 'activity' } : {}), ...(f.shared ? { sharedQuestionIds: f.shared } : {}),
  };
}
function fromData(d: Record<string, any>): Form {
  return {
    topicId: d['topicId'] ? String(d['topicId']) : '', title: String(d['title'] ?? ''), summary: String(d['summary'] ?? ''), xpReward: String(d['xpReward'] ?? 20),
    blocks: Array.isArray(d['blocks']) && d['blocks'].length ? d['blocks'].map((b: any) => ({ kind: b.kind, body: String(b.body ?? ''), mediaId: b.mediaId ?? null, ...(b.kind === 'audio' ? { audio: b.data } : b.kind === 'animation' ? { json: JSON.stringify(b.data, null, 2) } : {}) })) : EMPTY.blocks,
    activity: d['role'] === 'activity', shared: Array.isArray(d['sharedQuestionIds']) ? d['sharedQuestionIds'] : null,
  };
}

export function LessonEditor({ revisionId }: { revisionId: number | null }) {
  const [form, setForm] = useState<Form>(EMPTY); const [loading, setLoading] = useState(true); const [structure, setStructure] = useState<Structure | null>(null);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [saved, setSaved] = useState<number | null>(revisionId);
  const [preview, setPreview] = useState<Record<number, boolean>>({});
  useEffect(() => {
    void (async () => {
      try {
        setStructure(await get<Structure>('/api/admin/structure'));
        if (revisionId !== null) {
          const rev = (await get<{ revision: RevisionDto }>(`/api/admin/revisions/${revisionId}`)).revision;
          if (rev.status !== 'draft' || rev.entityType !== 'lesson') throw new ApiError(409, 'not_editable', 'Só rascunhos de aulas podem ser editados.');
          setForm(fromData(rev.data));
        }
      } catch (e) { setErr(e instanceof ApiError ? e.message : 'Erro ao carregar.'); }
      finally { setLoading(false); }
    })();
  }, [revisionId]);
  const guard = useUnsaved(form, !loading);
  if (loading) return <Loading />;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setBlock = (i: number, patch: Partial<Block>) => set('blocks', form.blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= form.blocks.length) return; const bs = [...form.blocks]; [bs[i], bs[j]] = [bs[j]!, bs[i]!]; set('blocks', bs); };

  async function upload(i: number, file: File | undefined, alt: string) {
    if (!file) return;
    setErr(null);
    try {
      const m = await uploadImage(file, alt); setBlock(i, { mediaId: m.id, alt: alt.trim() });
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Falha no envio da imagem.'); }
  }
  async function save(andSubmit: boolean) {
    const broken = form.blocks.findIndex((b) => b.kind === 'animation' && !parseScene(b.json)); if (broken >= 0) { setErr(`Bloco ${broken + 1}: o texto da animação não está completo. Confira vírgulas, aspas e a lista "steps".`); return; }
    setBusy(true); setErr(null);
    try {
      let id = saved;
      if (id === null) { id = (await post<{ revision: RevisionDto }>('/api/admin/revisions', { entityType: 'lesson', entityId: null, data: toLessonPayload(form) })).revision.id; setSaved(id); }
      else await put(`/api/admin/revisions/${id}`, { data: toLessonPayload(form) });
      guard.saved();
      if (andSubmit) await post(`/api/admin/revisions/${id}/submit`);
      navigate(`/admin/revisoes/${id}`);
    } catch (e) { setErr(e instanceof ApiError ? (e.details.length ? e.details.map((d) => d.message).join(' ') : e.message) : 'Não foi possível salvar.'); }
    finally { setBusy(false); }
  }
  return (
    <>
      <h1>{revisionId === null ? 'Nova aula' : `Editar rascunho #${revisionId}`}</h1>
      {err ? <Banner kind="error">{err}</Banner> : null}
      <form className="editor" onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void save(false); }}>
        <Field label="Tópico">
          <Select name="topicId" value={form.topicId} onChange={(v) => set('topicId', v)}>
            <option value="">Selecione…</option>
            {structure?.subjects.flatMap((s) => [...new Set(s.topics.map((t) => t.unit))].map((u) => <optgroup key={`${s.name}/${u}`} label={u ? `${s.name} › ${u}` : s.name}>{s.topics.filter((t) => t.unit === u).map((t) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}</optgroup>))}
          </Select>
        </Field>
        <Field label="Título"><TextInput name="title" value={form.title} onChange={(v) => set('title', v)} maxLength={200} /></Field>
        <Field label="Resumo"><TextArea name="summary" value={form.summary} onChange={(v) => set('summary', v)} rows={2} maxLength={500} /></Field>
        <Field label="XP ao concluir"><TextInput name="xpReward" value={form.xpReward} onChange={(v) => set('xpReward', v)} maxLength={4} /></Field>
        <label className="check"><input type="checkbox" name="activity" checked={form.activity} onChange={() => set('activity', !form.activity)} /> É uma atividade de prática (o aluno vê “Atividade”, e não “Lição”)</label>
        {form.shared?.length ? <p className="muted">Reaproveita {form.shared.length} questões de outras lições.</p> : null}
        <h2>Conteúdo</h2>
        <p className="muted">Escreva em Markdown. Fórmulas: <code>$x^2$</code> no texto ou <code>$$ ... $$</code> em bloco. HTML digitado aparece como texto.</p>
        {form.blocks.map((b, i) => (
          <div key={i} className={`block block-kind-${b.kind}`}>
            <div className="block-head">
              <strong>{i + 1}.</strong>
              <Select aria-label={`Tipo do bloco ${i + 1}`} name={`kind${i}`} value={b.kind} onChange={(v) => setBlock(i, { kind: v as Kind, mediaId: v === 'image' ? b.mediaId : null, ...(v === 'audio' && !b.audio ? { audio: { title: '', audioId: null } } : v === 'animation' && !b.json ? { json: MODEL } : {}) })}>
                {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </Select>
              <span className="spacer" />
              <Button aria-label={`Subir o bloco ${i + 1}`} onClick={() => move(i, -1)} disabled={i === 0}>↑</Button><Button aria-label={`Descer o bloco ${i + 1}`} onClick={() => move(i, 1)} disabled={i === form.blocks.length - 1}>↓</Button>
              <Button aria-label={`Remover o bloco ${i + 1}`} kind="danger" onClick={() => set('blocks', form.blocks.filter((_, j) => j !== i))} disabled={form.blocks.length === 1}>Remover</Button>
            </div>
            {b.kind === 'image' ? (
              <>
                {b.mediaId !== null ? <img className="thumb" src={`/api/media/${b.mediaId}`} alt={b.alt ?? ''} /> : null}
                <Field label="Texto alternativo" hint="Descreva a imagem para quem não pode vê-la. Obrigatório."><TextInput name={`alt${i}`} value={b.alt ?? ''} onChange={(v) => setBlock(i, { alt: v })} maxLength={300} /></Field>
                <Field label="Arquivo (PNG, JPEG ou WebP, até 2 MB)">
                  <input type="file" name={`file${i}`} accept="image/png,image/jpeg,image/webp" onChange={(e: { target: { files: FileList | null; value: string } }) => { const f = e.target.files?.[0]; e.target.value = ''; /* permite escolher o mesmo arquivo de novo após um erro */ void upload(i, f, b.alt ?? ''); }} />
                </Field>
                <Field label="Legenda (opcional, Markdown)"><TextArea name={`body${i}`} value={b.body} onChange={(v) => setBlock(i, { body: v })} rows={2} maxLength={500} /></Field>
              </>
            ) : b.kind === 'audio' ? (
              <>
                <Field label="Título do áudio"><TextInput name={`audioTitle${i}`} value={b.audio?.title ?? ''} onChange={(v) => setBlock(i, { audio: { title: v, audioId: b.audio?.audioId ?? null } })} maxLength={200} /></Field>
                <Field label="Gravação (opcional: MP3, M4A, OGG ou WAV, até 10 MB)" hint="Sem gravação, a voz do aparelho do aluno lê o texto abaixo."><input type="file" name={`audio${i}`} accept="audio/*" onChange={(e: { target: { files: FileList | null; value: string } }) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; setErr(null); void uploadAudio(f, b.audio?.title ?? '').then((a) => setBlock(i, { audio: { title: b.audio?.title ?? '', audioId: a.id } }), (x) => setErr(x instanceof ApiError ? x.message : 'Falha no envio do áudio.')); }} /></Field>
                {b.audio?.audioId ? <div className="row"><audio controls preload="none" src={`/api/audio/${b.audio.audioId}`} /><Button kind="danger" onClick={() => setBlock(i, { audio: { title: b.audio!.title, audioId: null } })}>Remover gravação</Button></div> : null}
                <Field label="Texto do áudio (transcrição)"><TextArea name={`body${i}`} value={b.body} onChange={(v) => setBlock(i, { body: v })} rows={6} maxLength={10_000} /></Field>
              </>
            ) : b.kind === 'animation' ? (
              <>
                <Field label="Descrição para quem não vê" hint="Conte em texto o que a animação mostra. Obrigatório."><TextArea name={`body${i}`} value={b.body} onChange={(v) => setBlock(i, { body: v })} rows={2} maxLength={2000} /></Field>
                <Field label="Animação (dados em JSON)" hint="O guia do pacote explica as seis cenas. Mude os valores e veja a prévia."><TextArea name={`json${i}`} value={b.json ?? ''} onChange={(v) => setBlock(i, { json: v })} rows={14} maxLength={60_000} /></Field>
              </>
            ) : <TextArea aria-label={`Texto do bloco ${i + 1}`} name={`body${i}`} value={b.body} onChange={(v) => setBlock(i, { body: v })} rows={6} maxLength={10_000} />}
            <div className="row"><Button onClick={() => setPreview({ ...preview, [i]: !preview[i] })}>{preview[i] ? 'Ocultar prévia' : 'Ver prévia'}</Button></div>
            {preview[i] ? <div className="preview" data-testid={`preview${i}`}>{b.kind === 'animation' ? (parseScene(b.json) ? <MediaPreview key={b.json} b={{ kind: b.kind, body: b.body, data: parseScene(b.json) }} /> : <p className="flag">O JSON ainda não está completo.</p>) : b.kind === 'audio' ? <MediaPreview b={{ kind: b.kind, body: b.body, data: b.audio }} /> : <Markdown source={b.body} />}</div> : null}
          </div>
        ))}
        <div className="row">
          <Button onClick={() => set('blocks', [...form.blocks, { kind: 'text', body: '', mediaId: null }])} disabled={form.blocks.length >= 60}>+ Adicionar bloco</Button>
        </div>
        <div className="row editor-actions">
          <Button type="submit" disabled={busy}>Salvar rascunho</Button>
          <Button kind="primary" disabled={busy} onClick={() => void save(true)}>Salvar e enviar para revisão</Button>
          <Button onClick={() => { if (guard.mayLeave()) navigate('/admin/revisoes'); }}>Cancelar</Button>
        </div>
      </form>
    </>
  );
}
