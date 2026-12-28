import type { GoalSeed } from './types';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const KEY = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;

/**
 * Confere a integridade do conteúdo ANTES de gravar no banco. Devolve a lista de problemas
 * (vazia = conteúdo válido). Roda no seed e nos testes, sobre o conteúdo real.
 */
export function validateContent(goals: GoalSeed[]): string[] {
  const errors: string[] = [];
  const err = (msg: string) => errors.push(msg);
  const goalSlugs = new Set<string>();
  const questionKeys = new Set<string>();

  for (const goal of goals) {
    const g = `objetivo '${goal.slug}'`;
    if (!SLUG.test(goal.slug)) err(`${g}: slug inválido`);
    if (goalSlugs.has(goal.slug)) err(`${g}: slug duplicado`);
    goalSlugs.add(goal.slug);
    if (!goal.name.trim() || !goal.description.trim()) err(`${g}: nome/descrição vazios`);
    if (!goal.available && goal.subjects.length > 0) {
      err(`${g}: objetivo indisponível não deveria ter disciplinas`);
    }
    if (goal.available && goal.subjects.length === 0) err(`${g}: objetivo disponível sem disciplinas`);

    const subjectSlugs = new Set<string>();
    for (const subject of goal.subjects) {
      const s = `${g} > disciplina '${subject.slug}'`;
      if (!SLUG.test(subject.slug)) err(`${s}: slug inválido`);
      if (subjectSlugs.has(subject.slug)) err(`${s}: slug duplicado`);
      subjectSlugs.add(subject.slug);
      if (subject.topics.length === 0) err(`${s}: sem tópicos`);

      const seenTopics = new Set<string>(); // só tópicos ANTERIORES valem como pré-requisito
      for (const topic of subject.topics) {
        const t = `${s} > tópico '${topic.slug}'`;
        if (!SLUG.test(topic.slug)) err(`${t}: slug inválido`);
        if (seenTopics.has(topic.slug)) err(`${t}: slug duplicado`);
        if (topic.prerequisite !== undefined && !seenTopics.has(topic.prerequisite)) {
          err(`${t}: pré-requisito '${topic.prerequisite}' não existe antes deste tópico`);
        }
        seenTopics.add(topic.slug);
        if (topic.lessons.length === 0) err(`${t}: sem lições`);

        const lessonSlugs = new Set<string>();
        for (const lesson of topic.lessons) {
          const l = `${t} > lição '${lesson.slug}'`;
          if (!SLUG.test(lesson.slug)) err(`${l}: slug inválido`);
          if (lessonSlugs.has(lesson.slug)) err(`${l}: slug duplicado`);
          lessonSlugs.add(lesson.slug);
          if (!lesson.title.trim() || !lesson.summary.trim()) err(`${l}: título/resumo vazios`);
          if (lesson.xpReward !== undefined && (!Number.isInteger(lesson.xpReward) || lesson.xpReward < 0)) {
            err(`${l}: xpReward inválido`);
          }
          if (lesson.questions.length < 3) err(`${l}: precisa de ao menos 3 questões`);

          for (const q of lesson.questions) {
            const qq = `${l} > questão '${q.key}'`;
            if (!KEY.test(q.key)) err(`${qq}: key inválida`);
            if (questionKeys.has(q.key)) err(`${qq}: key duplicada no banco inteiro`);
            questionKeys.add(q.key);
            if (!q.prompt.trim()) err(`${qq}: enunciado vazio`);
            if (!q.explanation.trim()) err(`${qq}: sem explicação`);
            if (!q.source.trim()) err(`${qq}: sem fonte`);
            if (q.options.length < 2 || q.options.length > 5) err(`${qq}: precisa de 2 a 5 alternativas`);
            if (q.options.some((o) => !o.trim())) err(`${qq}: alternativa vazia`);
            if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== q.options.length) {
              err(`${qq}: alternativas repetidas`);
            }
            if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct >= q.options.length) {
              err(`${qq}: índice da alternativa correta fora do intervalo`);
            }
          }
        }
      }
    }
  }
  return errors;
}
