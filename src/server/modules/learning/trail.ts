import type { NextLesson, SubjectSummary, TrailSubject, TrailTopic } from '../../../shared/api';

export interface LessonProgress {
  bestPercent: number;
  completed: boolean;
}

export type ProgressMap = ReadonlyMap<number, LessonProgress>;

/** Percentual mínimo de acertos para uma lição contar como concluída. */
export const PASS_PERCENT = 70;

export const isPassing = (correct: number, total: number): boolean => total > 0 && correct * 100 >= total * PASS_PERCENT;

/**
 * Estado da trilha. FUNÇÃO PURA (sem banco): é a ÚNICA fonte das regras de desbloqueio,
 * usada tanto para desenhar a trilha quanto para decidir se uma lição pode ser aberta.
 *
 * Regras:
 *  - Tópico liberado = todos os seus pré-requisitos concluídos (sem pré-requisito = livre).
 *  - Lição concluída = aprovada alguma vez. Disponível = tópico liberado e (primeira lição
 *    ou a obrigatória anterior concluída). As demais ficam bloqueadas.
 *  - Lição opcional não trava a seguinte nem conta para concluir o tópico.
 *  - O que o aluno já começou NUNCA volta a ser trancado, mesmo que entre conteúdo novo antes dele na trilha.
 *  - Tópico concluído (status 'mastered', a estrela acesa) = todas as lições obrigatórias concluídas; em progresso = ao menos uma.
 *    Concluir NÃO é dominar: o domínio é estimado pelo motor pedagógico (pedagogy/) a partir das respostas.
 */
export function computeTrail(catalog: SubjectSummary[], progress: ProgressMap): TrailSubject[] {
  const doneIn = (t: SubjectSummary['topics'][number]) => t.lessons.filter((l) => l.required && progress.get(l.id)?.completed).length;
  const needed = (t: SubjectSummary['topics'][number]) => t.lessons.filter((l) => l.required).length;
  // Pré-requisito pode estar em outra matéria: primeiro se vê tudo o que já foi concluído.
  const complete = new Set(catalog.flatMap((s) => s.topics).filter((t) => needed(t) > 0 && doneIn(t) === needed(t)).map((t) => t.id));
  return catalog.map((subject) => {
    const topics: TrailTopic[] = [];

    for (const topic of subject.topics) {
      const done = doneIn(topic);
      const started = topic.lessons.some((l) => progress.get(l.id)?.completed);
      const unlocked = topic.prerequisites.every((p) => complete.has(p.id)) || started;
      const allDone = complete.has(topic.id);

      let previousCompleted = true;
      const lessons = topic.lessons.map((l) => {
        const p = progress.get(l.id);
        const completed = p?.completed === true;
        const status = completed ? 'completed' : unlocked && previousCompleted ? 'available' : 'locked';
        if (l.required) previousCompleted = completed;
        return { ...l, status, bestPercent: p ? p.bestPercent : null } as const;
      });

      const status = !unlocked ? 'locked' : allDone ? 'mastered' : started ? 'in_progress' : 'available';
      topics.push({
        id: topic.id,
        slug: topic.slug,
        name: topic.name,
        description: topic.description,
        position: topic.position,
        prerequisites: topic.prerequisites,
        unit: topic.unit,
        status,
        completedLessons: done,
        totalLessons: needed(topic),
        lessons: [...lessons],
      });
    }
    return { id: subject.id, slug: subject.slug, name: subject.name, position: subject.position, area: subject.area, topics };
  });
}

/**
 * Próxima lição recomendada: continua um tópico já iniciado, se houver; senão o primeiro
 * tópico liberado. Devolve null quando não resta nada disponível (tudo concluído).
 */
export function pickNext(trail: TrailSubject[], openAttemptLessonIds: ReadonlySet<number> = new Set()): NextLesson | null {
  const candidates: { lesson: TrailTopic['lessons'][number]; topic: TrailTopic; subject: TrailSubject; started: boolean }[] = [];
  for (const subject of trail) {
    for (const topic of subject.topics) {
      const lesson = topic.lessons.find((l) => l.required && l.status === 'available');
      if (lesson) candidates.push({ lesson, topic, subject, started: topic.status === 'in_progress' });
    }
  }
  const chosen = candidates.find((c) => c.started) ?? candidates[0];
  if (!chosen) return null;
  return {
    lessonId: chosen.lesson.id,
    lessonTitle: chosen.lesson.title,
    topicName: chosen.topic.name,
    subjectName: chosen.subject.name,
    topicCompleted: chosen.topic.completedLessons,
    topicTotal: chosen.topic.totalLessons,
    resuming: openAttemptLessonIds.has(chosen.lesson.id),
  };
}

export function findLesson(trail: TrailSubject[], lessonId: number) {
  for (const subject of trail) {
    for (const topic of subject.topics) {
      const lesson = topic.lessons.find((l) => l.id === lessonId);
      if (lesson) return { lesson, topic, subject };
    }
  }
  return null;
}
