import { useEffect, useState } from 'react';
import { ApiError, get, post, put } from '../api';
import { uploadImage } from '../upload';
import { navigate } from '../router';
import { useUnsaved } from '../unsaved';
import { Markdown } from '../../shared/Markdown';
import { Banner, Button, Field, Loading, Select, TextArea, TextInput } from '../ui';
import type { RevisionDto } from './RevisionList';

type Kind = 'text' | 'example' | 'callout' | 'image';
interface Block { kind: Kind; body: string; mediaId: number | null; alt?: string }
interface Form { topicId: string; title: string; summary: string; xpReward: string; blocks: Block[] }
interface Structure { subjects: { name: string; topics: { id: number; name: string; unit: string }[] }[] }
const KIND_LABEL: Record<Kind, string> = { text: 'Texto', example: 'Exemplo', callout: 'Destaque', image: 'Imagem' };
const EMPTY: Form = { topicId: '', title: '', summary: '', xpReward: '20', blocks: [{ kind: 'text', body: '', mediaId: null }] };

export function toLessonPayload(f: Form) {
  return {
    topicId: Number(f.topicId) || null, title: f.title.trim(), summary: f.summary.trim(), xpReward: Number(f.xpReward),
    blocks: f.blocks.map((b) => ({ kind: b.kind, body: b.body, mediaId: b.kind === 'image' ? b.mediaId : null })),
  };
}
function fromData(d: Record<string, any>): Form {
  return {
    topicId: d['topicId'] ? String(d['topicId']) : '', title: String(d['title'] ?? ''), summary: String(d['summary'] ?? ''), xpReward: String(d['xpReward'] ?? 20),
    blocks: Array.isArray(d['blocks']) && d['blocks'].length ? d['blocks'].map((b: any) => ({ kind: b.kind, body: String(b.body ?? ''), mediaId: b.mediaId ?? null })) : EMPTY.blocks,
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
        <h2>Conteúdo</h2>
        <p className="muted">Escreva em Markdown. Fórmulas: <code>$x^2$</code> no texto ou <code>$$ ... $$</code> em bloco. HTML digitado aparece como texto.</p>
        {form.blocks.map((b, i) => (
          <div key={i} className={`block block-kind-${b.kind}`}>
            <div className="block-head">
              <strong>{i + 1}.</strong>
              <Select aria-label={`Tipo do bloco ${i + 1}`} name={`kind${i}`} value={b.kind} onChange={(v) => setBlock(i, { kind: v as Kind, mediaId: v === 'image' ? b.mediaId : null })}>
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
            ) : <TextArea aria-label={`Texto do bloco ${i + 1}`} name={`body${i}`} value={b.body} onChange={(v) => setBlock(i, { body: v })} rows={6} maxLength={10_000} />}
            <div className="row"><Button onClick={() => setPreview({ ...preview, [i]: !preview[i] })}>{preview[i] ? 'Ocultar prévia' : 'Ver prévia'}</Button></div>
            {preview[i] ? <div className="preview" data-testid={`preview${i}`}><Markdown source={b.body} /></div> : null}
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
