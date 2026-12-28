import { FORMAT_NAME, showBlanks, type Interaction } from '../../shared/interactions';
import { splitAtImage } from '../../shared/question-text';
import { Markdown } from '../shared/Markdown';

const L = ({ items, ordered = false }: { items: string[]; ordered?: boolean }) => { const T = ordered ? 'ol' : 'ul'; return <T>{items.map((x, i) => <li key={i}><Markdown source={x} inline /></li>)}</T>; };
/** Gabarito dos outros tipos. Tolera rascunho sem resposta. */
function Answer({ i }: { i: Interaction }) {
  const none = <p className="flag">Falta o gabarito.</p>; const d = i as any;
  return <div><span className="tag">{FORMAT_NAME[i.format]}</span>{i.format === 'multiple_select' ? <ol className="options" type="A">{i.options.map((o, n) => <li key={n} className={d.correct?.includes(n) ? 'correct' : ''}><Markdown source={o} inline />{d.correct?.includes(n) ? <span className="tag">correta</span> : null}</li>)}</ol> : i.format === 'true_false' ? (d.value === undefined ? none : <p><strong>{d.value ? 'Verdadeiro' : 'Falso'}</strong></p>) : i.format === 'numeric' ? (d.value === undefined ? none : <p><strong>{String(d.value).replace('.', ',')} {d.unit}</strong>{d.tolerance ? ` (aceita ± ${String(d.tolerance).replace('.', ',')})` : ''}</p>)
    : i.format === 'short_text' ? (d.accepted ? <p>Aceita: <strong>{d.accepted.join(' | ')}</strong>{d.caseSensitive ? ' (grafia exata)' : ''}</p> : none) : i.format === 'fill_blanks' ? (d.blanks ? <L ordered items={d.blanks.map((b: string[]) => b.join(' | '))} /> : none) : i.format === 'matching' ? (d.pairs ? <L items={i.left.map((l, n) => `${l} → **${i.right[d.pairs[n]] ?? '?'}**`)} /> : none) : i.format === 'ordering' ? (d.order ? <L ordered items={d.order.map((o: number) => i.items[o] ?? '?')} /> : none)
    : d.expected ? <><Markdown source={d.expected} />{d.criteria?.length ? <L items={d.criteria} /> : null}</> : none}</div>;
}
/** A questão como o estudante vê: fórmulas, tabelas e a imagem no lugar marcado por [imagem]. */
export function QuestionPreview({ prompt, options, correct, explanation, mediaId, imageSrc, interaction }: { prompt: string; options: string[]; correct: number; explanation: string; mediaId: number | null; /** imagem que ainda não está no CMS (prévia de pacote) */ imageSrc?: string | undefined; interaction?: Interaction | undefined }) {
  const { before, after } = splitAtImage(interaction ? showBlanks(prompt) : prompt);
  return (
    <div className="q-preview">
      <div className="prompt">{before ? <Markdown source={before} breaks /> : null}{mediaId !== null || imageSrc ? <img className="thumb light" src={imageSrc ?? `/api/media/${mediaId}`} alt="Imagem da questão" /> : null}{after ? <Markdown source={after} breaks /> : null}</div>
      {interaction ? <Answer i={interaction} /> : <ol className="options" type="A">{options.map((o, i) => <li key={i} className={correct === i ? 'correct' : ''}><Markdown source={o} inline />{correct === i ? <span className="tag">correta</span> : null}</li>)}</ol>}
      <h2 className="panel-title">Explicação</h2><Markdown source={explanation} breaks />
    </div>
  );
}
