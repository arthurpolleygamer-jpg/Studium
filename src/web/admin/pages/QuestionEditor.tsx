import { useEffect, useState } from 'react';
import { ApiError, get, post, put } from '../api';
import { DIFFICULTY_LABEL, ORIGIN_LABEL } from '../labels';
import { FORMAT_NAME, type Interaction, type InteractionFormat } from '../../../shared/interactions';
import { BLANK, InteractionEditor, toEdit, toSave } from '../InteractionEditor';
import { MAX_OPTIONS, MIN_OPTIONS, OPTION_LETTERS } from '../../../shared/question-text';
import { QuestionPreview } from '../QuestionPreview';
import { uploadImage } from '../upload';
import { navigate } from '../router';
import { useUnsaved } from '../unsaved';
import { Banner, Button, Field, Loading, Select, TextArea, TextInput } from '../ui';
import type { RevisionDto } from './RevisionList';

interface Structure { subjects: { id: number; name: string; topics: { id: number; name: string; lessons: { id: number; title: string; status: string }[] }[] }[] }
interface Bank { id: number; name: string; kind: string; rightsStatus: string }
interface Ref { id: number; title: string; verified: boolean }

interface Form { lessonId: string; prompt: string; options: string[]; correct: number; explanation: string; difficulty: string; source: string; origin: string; bankId: string; year: string; referenceIds: number[]; mediaId: number | null; /** nulo = múltipla escolha */ interaction: Interaction | null }
const EMPTY: Form = { lessonId: '', prompt: '', options: ['', '', '', ''], correct: 0, explanation: '', difficulty: 'medio', source: 'autoral', origin: 'authorial', bankId: '', year: '', referenceIds: [], mediaId: null, interaction: null };

export function toPayload(f: Form) {
  return {
    lessonId: Number(f.lessonId) || null, prompt: f.prompt.trim(), ...(f.interaction ? { options: [], correct: -1, interaction: toSave(f.interaction) } : { options: f.options.map((o) => o.trim()), correct: f.correct }),
    explanation: f.explanation.trim(), difficulty: f.difficulty, source: f.source.trim(), origin: f.origin,
    bankId: f.bankId ? Number(f.bankId) : null, year: f.year.trim() ? Number(f.year) : null, referenceIds: f.referenceIds, mediaId: f.mediaId,
  };
}
function fromData(d: Record<string, any>): Form {
  return {
    lessonId: d['lessonId'] ? String(d['lessonId']) : '', prompt: String(d['prompt'] ?? ''),
    options: Array.isArray(d['options']) && d['options'].length >= MIN_OPTIONS && d['options'].length <= MAX_OPTIONS ? d['options'].map(String) : ['', '', '', ''],
    interaction: d['interaction'] ? toEdit(d['interaction']) : null, correct: Number.isInteger(d['correct']) && d['correct'] >= 0 ? d['correct'] : 0, explanation: String(d['explanation'] ?? ''),
    difficulty: String(d['difficulty'] ?? 'medio'), source: String(d['source'] ?? ''), origin: String(d['origin'] ?? 'authorial'),
    bankId: d['bankId'] ? String(d['bankId']) : '', year: d['year'] ? String(d['year']) : '', referenceIds: Array.isArray(d['referenceIds']) ? d['referenceIds'] : [], mediaId: typeof d['mediaId'] === 'number' ? d['mediaId'] : null,
  };
}

export function QuestionEditor({ revisionId }: { revisionId: number | null }) {
  const [form, setForm] = useState<Form>(EMPTY); const [loading, setLoading] = useState(true);
  const [structure, setStructure] = useState<Structure | null>(null); const [banks, setBanks] = useState<Bank[]>([]); const [refs, setRefs] = useState<Ref[]>([]);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [saved, setSaved] = useState<number | null>(revisionId);
  const [alt, setAlt] = useState(''); const [preview, setPreview] = useState(false);
  useEffect(() => {
    void (async () => {
      try {
        const [s, b, r] = await Promise.all([get<Structure>('/api/admin/structure'), get<{ banks: Bank[] }>('/api/admin/banks'), get<{ references: Ref[] }>('/api/admin/references?limit=200')]);
        setStructure(s); setBanks(b.banks); setRefs(r.references);
        if (revisionId !== null) {
          const rev = (await get<{ revision: RevisionDto }>(`/api/admin/revisions/${revisionId}`)).revision;
          if (rev.status !== 'draft' || rev.entityType !== 'question') throw new ApiError(409, 'not_editable', 'Só rascunhos de questões podem ser editados.');
          setForm(fromData(rev.data));
        }
      } catch (e) { setErr(e instanceof ApiError ? e.message : 'Erro ao carregar.'); }
      finally { setLoading(false); }
    })();
  }, [revisionId]);
  const guard = useUnsaved(form, !loading);
  if (loading) return <Loading />;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function save(andSubmit: boolean) {
    setBusy(true); setErr(null);
    try {
      let id = saved;
      if (id === null) { id = (await post<{ revision: RevisionDto }>('/api/admin/revisions', { entityType: 'question', entityId: null, data: toPayload(form) })).revision.id; setSaved(id); }
      else await put(`/api/admin/revisions/${id}`, { data: toPayload(form) });
      guard.saved();
      if (andSubmit) await post(`/api/admin/revisions/${id}/submit`);
      navigate(`/admin/revisoes/${id}`);
    } catch (e) {
      setErr(e instanceof ApiError ? (e.details.length ? e.details.map((d) => d.message).join(' ') : e.message) : 'Não foi possível salvar.');
    } finally { setBusy(false); }
  }
  async function upload(file: File | undefined) {
    if (!file) return; setErr(null);
    try { const m = await uploadImage(file, alt); set('mediaId', m.id); } catch (e) { setErr(e instanceof ApiError ? e.message : 'Falha no envio da imagem.'); }
  }
  const needsBank = form.origin !== 'authorial';
  return (
    <>
      <h1>{revisionId === null ? 'Nova questão' : `Editar rascunho #${revisionId}`}</h1>
      {err ? <Banner kind="error">{err}</Banner> : null}
      <form className="editor" onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void save(false); }}>
        <Field label="Lição">
          <Select name="lessonId" value={form.lessonId} onChange={(v) => set('lessonId', v)}>
            <option value="">Selecione…</option>
            {structure?.subjects.flatMap((s) => s.topics.filter((t) => t.lessons.some((l) => l.status === 'published')).map((t) => (
              <optgroup key={t.id} label={`${s.name} › ${t.name}`}>{t.lessons.filter((l) => l.status === 'published').map((l) => <option key={l.id} value={String(l.id)}>{l.title}</option>)}</optgroup>
            )))}
          </Select>
        </Field>
        <p className="muted">Fórmulas: <code>$x^2$</code> no texto ou <code>$$ ... $$</code> em linha própria. <code>**negrito**</code> e tabelas Markdown também funcionam.</p>
        <Field label="Enunciado" hint="Com imagem: escreva [imagem] numa linha sozinha para dizer onde ela entra. Sem isso, ela vem depois do texto."><TextArea name="prompt" value={form.prompt} onChange={(v) => set('prompt', v)} rows={6} maxLength={2000} /></Field>
        <fieldset><legend>Imagem (opcional: gráfico, mapa, tirinha)</legend>
          {form.mediaId !== null ? <><img className="thumb light" src={`/api/media/${form.mediaId}`} alt="Imagem da questão" /><Button kind="danger" onClick={() => set('mediaId', null)}>Remover imagem</Button></> : (
            <><Field label="Texto alternativo" hint="Descreva o que a imagem mostra, com os dados necessários para resolver, sem entregar a resposta. Obrigatório."><TextInput name="alt" value={alt} onChange={setAlt} maxLength={200} /></Field>
              <Field label="Arquivo (PNG, JPEG ou WebP, até 2 MB)"><input type="file" name="image" accept="image/png,image/jpeg,image/webp" onChange={(e: { target: { files: FileList | null; value: string } }) => { const f = e.target.files?.[0]; e.target.value = ''; void upload(f); }} /></Field></>)}
        </fieldset>
        <Field label="Tipo de resposta"><Select name="format" value={form.interaction?.format ?? 'multiple_choice'} onChange={(v) => set('interaction', v === 'multiple_choice' ? null : BLANK[v as InteractionFormat])}>{Object.entries(FORMAT_NAME).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        {form.interaction ? <InteractionEditor key={form.interaction.format} value={form.interaction} onChange={(v) => set('interaction', v)} /> : <fieldset className="options-edit"><legend>Alternativas (marque a correta)</legend>
          {form.options.map((o, i) => (
            <div className={`row opt ${form.correct === i ? 'on' : ''}`} key={i}>
              <input type="radio" name="correct" aria-label={`Alternativa ${OPTION_LETTERS[i]} é a correta`} checked={form.correct === i} onChange={() => set('correct', i)} />
              <span className="letter">{OPTION_LETTERS[i]}</span>
              <TextInput aria-label={`Texto da alternativa ${OPTION_LETTERS[i]}`} name={`option${i}`} value={o} onChange={(v) => set('options', form.options.map((x, j) => (j === i ? v : x)))} maxLength={500} />
            </div>
          ))}
          {form.options.length < MAX_OPTIONS ? <Button onClick={() => set('options', [...form.options, ''])}>+ Adicionar alternativa E</Button>
            : <div className="row"><Button disabled={form.correct >= MIN_OPTIONS} onClick={() => set('options', form.options.slice(0, MIN_OPTIONS))}>Remover alternativa E</Button>{form.correct >= MIN_OPTIONS ? <span className="field-hint">A E é a correta: marque outra antes de removê-la.</span> : null}</div>}
        </fieldset>}
        <Field label="Explicação" hint="Explique o raciocínio sem citar a posição (não escreva “a alternativa B”)."><TextArea name="explanation" value={form.explanation} onChange={(v) => set('explanation', v)} rows={4} maxLength={4000} /></Field>
        <div className="row"><Button onClick={() => setPreview(!preview)}>{preview ? 'Ocultar prévia' : 'Ver como o aluno vê'}</Button></div>
        {preview ? <div className="panel" data-testid="question-preview"><QuestionPreview prompt={form.prompt} options={form.options} correct={form.correct} explanation={form.explanation} mediaId={form.mediaId} interaction={form.interaction ?? undefined} /></div> : null}
        <div className="grid2">
          <Field label="Dificuldade"><Select name="difficulty" value={form.difficulty} onChange={(v) => set('difficulty', v)}>{Object.entries(DIFFICULTY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Origem"><Select name="origin" value={form.origin} onChange={(v) => set('origin', v)}>{Object.entries(ORIGIN_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Fonte" hint="Ex.: autoral, ENEM 2022."><TextInput name="source" value={form.source} onChange={(v) => set('source', v)} maxLength={200} /></Field>
          <Field label="Ano"><TextInput name="year" value={form.year} onChange={(v) => set('year', v)} maxLength={4} /></Field>
        </div>
        <Field label="Banco de questões" hint={needsBank ? 'Obrigatório: o banco precisa ter direitos liberados para publicar.' : 'Opcional para questões autorais.'}>
          <Select name="bankId" value={form.bankId} onChange={(v) => set('bankId', v)}>
            <option value="">{needsBank ? 'Selecione…' : 'Banco autoral do STUDIUM'}</option>
            {banks.map((b) => <option key={b.id} value={String(b.id)}>{b.name} ({b.rightsStatus})</option>)}
          </Select>
        </Field>
        <fieldset><legend>Referências verificadas</legend>
          {refs.length === 0 ? <p className="muted">Nenhuma referência cadastrada.</p> : refs.map((r) => (
            <label key={r.id} className="check"><input type="checkbox" checked={form.referenceIds.includes(r.id)}
              onChange={(e: { target: { checked: boolean } }) => set('referenceIds', e.target.checked ? [...form.referenceIds, r.id] : form.referenceIds.filter((x) => x !== r.id))} />
              {r.title}{r.verified ? '' : ' (não verificada)'}</label>
          ))}
        </fieldset>
        <div className="row editor-actions">
          <Button type="submit" disabled={busy}>Salvar rascunho</Button>
          <Button kind="primary" disabled={busy} onClick={() => void save(true)}>Salvar e enviar para revisão</Button>
          <Button onClick={() => { if (guard.mayLeave()) navigate('/admin/revisoes'); }}>Cancelar</Button>
        </div>
      </form>
    </>
  );
}
