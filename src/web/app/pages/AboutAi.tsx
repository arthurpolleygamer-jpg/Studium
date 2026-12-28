import { Link } from '../../shared/router';
import { Back } from '../icons';

/**
 * Nota pública sobre IA. TEXTO EM RASCUNHO: a redação final é decisão do responsável pelo produto.
 * Cada frase precisa ser garantida pelo sistema (ver architecture.md): marca aiAssisted permanente, aprovação
 * obrigatória por outra pessoa, correção pelo gabarito e trilha/revisão determinísticas.
 */
export function AboutAi() {
  return (
    <>
      <div className="row"><Link to="/perfil" className="icon-btn" aria-label="Voltar ao perfil"><Back /></Link><h1 className="title" style={{ margin: 0 }}>Como usamos IA</h1></div>
      <section className="card settings"><div className="strong">Questões</div>
        <p className="muted para">Algumas questões podem ser escritas com apoio de inteligência artificial. Elas só são publicadas depois que outra pessoa da equipe lê e aprova.</p>
        <p className="muted para">Quando isso acontece, a própria questão mostra um aviso.</p></section>
      <section className="card settings"><div className="strong">Correção e trilha</div>
        <p className="muted para">Suas respostas são corrigidas pelo gabarito da questão. A ordem da trilha e as datas de revisão seguem regras fixas. Nenhuma IA decide sua nota.</p></section>
      <section className="card settings"><div className="strong">Pode haver erros</div>
        <p className="muted para">A revisão reduz erros, mas não elimina todos. Confira informações importantes na fonte oficial, como o edital da sua prova.</p></section>
    </>
  );
}
