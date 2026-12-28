import { splitAtImage } from '../../shared/question-text';
import { Markdown } from '../shared/Markdown';

/** A questão como o estudante vê: fórmulas, tabelas e a imagem no lugar marcado por [imagem]. */
export function QuestionPreview({ prompt, options, correct, explanation, mediaId, imageSrc }: { prompt: string; options: string[]; correct: number; explanation: string; mediaId: number | null; /** imagem que ainda não está no CMS (prévia de pacote) */ imageSrc?: string | undefined }) {
  const { before, after } = splitAtImage(prompt);
  return (
    <div className="q-preview">
      <div className="prompt">{before ? <Markdown source={before} breaks /> : null}{mediaId !== null || imageSrc ? <img className="thumb light" src={imageSrc ?? `/api/media/${mediaId}`} alt="Imagem da questão" /> : null}{after ? <Markdown source={after} breaks /> : null}</div>
      <ol className="options" type="A">{options.map((o, i) => <li key={i} className={correct === i ? 'correct' : ''}><Markdown source={o} inline />{correct === i ? <span className="tag">correta</span> : null}</li>)}</ol>
      <h2 className="panel-title">Explicação</h2><Markdown source={explanation} breaks />
    </div>
  );
}
