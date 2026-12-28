import { transaction, type Db } from '../../db/connection';
import type { GoalSeed } from './types';
import { syncBaseline } from '../cms/data';
import { createNodeIn } from '../curriculum/nodes';
import { ensurePathIn, ensureSectionIn, ensureStageIn, placeLessonIn } from '../curriculum/paths';
import { findSubject, findTopic } from './organize';
import { validateContent } from './validate';

export interface SeedResult {
  goals: number;
  subjects: number;
  topics: number;
  lessons: number;
  questions: number;
  /** Questões que existem no banco mas não estão mais no conteúdo. Não são apagadas
   *  (há progresso de alunos apontando para elas); fica a cargo de quem opera decidir. */
  orphanedQuestionKeys: string[];
  /** Lições que o CMS já editou: o seed as deixou intactas (e às suas questões). */
  skippedCmsLessons: number;
}

interface IdRow {
  id: number;
}

/**
 * Carga INICIAL de conteúdo, IDEMPOTENTE: rodar de novo atualiza textos e ordem sem duplicar
 * nem trocar IDs, então o progresso dos alunos nunca é perdido.
 * O banco é a fonte da verdade: lições que o CMS já editou/publicou/arquivou (`cms_locked`)
 * NÃO são tocadas, nem as suas questões. O seed nunca desfaz trabalho editorial.
 */
export function seedContent(db: Db, goals: GoalSeed[]): SeedResult {
  const problems = validateContent(goals);
  if (problems.length) {
    throw new Error(`Conteúdo inválido (${problems.length} problema(s)):\n- ${problems.join('\n- ')}`);
  }

  const upsertGoal = db.prepare(
    `INSERT INTO goals (slug, name, description, available, position) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(slug) DO UPDATE SET name = excluded.name, description = excluded.description,
       available = excluded.available, position = excluded.position
     RETURNING id`,
  );
  const findLesson = db.prepare('SELECT id, cms_locked FROM lessons WHERE topic_id = ? AND slug = ?');
  const questionLock = db.prepare(
    'SELECT l.cms_locked FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.key = ?',
  );
  const upsertLesson = db.prepare(
    `INSERT INTO lessons (topic_id, slug, title, summary, position, xp_reward) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(topic_id, slug) DO UPDATE SET title = excluded.title, summary = excluded.summary,
       position = excluded.position, xp_reward = excluded.xp_reward
     RETURNING id`,
  );
  // Libera as posições antes de regravar, para reordenar questões sem violar UNIQUE(lesson_id, position).
  const parkQuestions = db.prepare('UPDATE questions SET position = -id WHERE lesson_id = ?');
  const upsertQuestion = db.prepare(
    `INSERT INTO questions (key, lesson_id, position, prompt, explanation, difficulty, source, bank_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT id FROM question_banks WHERE slug = 'autoral-studium'))
     ON CONFLICT(key) DO UPDATE SET lesson_id = excluded.lesson_id, position = excluded.position,
       prompt = excluded.prompt, explanation = excluded.explanation,
       difficulty = excluded.difficulty, source = excluded.source
     RETURNING id`,
  );
  const clearCorrect = db.prepare('UPDATE question_options SET is_correct = 0 WHERE question_id = ?');
  const upsertOption = db.prepare(
    `INSERT INTO question_options (question_id, position, label, is_correct) VALUES (?, ?, ?, ?)
     ON CONFLICT(question_id, position) DO UPDATE SET label = excluded.label, is_correct = excluded.is_correct`,
  );
  const trimOptions = db.prepare('DELETE FROM question_options WHERE question_id = ? AND position >= ?');

  const result: SeedResult = { goals: 0, subjects: 0, topics: 0, lessons: 0, questions: 0, orphanedQuestionKeys: [], skippedCmsLessons: 0 };
  const seenKeys = new Set<string>();

  transaction(db, () => {
    goals.forEach((goal, gi) => {
      const goalId = (upsertGoal.get(goal.slug, goal.name, goal.description, goal.available ? 1 : 0, gi + 1) as unknown as IdRow).id;
      result.goals++;

      goal.subjects.forEach((subject) => {
        // A disciplina é do conhecimento, não do objetivo: se já existir, é reaproveitada. Nome e lugar são do plano (organize.ts) e da equipe.
        const subjectId = findSubject(db, subject.slug) ?? createNodeIn(db, null, { parentId: null, nodeType: 'disciplina', slug: subject.slug, name: subject.name });
        const pathId = ensurePathIn(db, goalId, goal.name);
        const sectionId = ensureSectionIn(db, pathId, subjectId);
        result.subjects++;
        const topicIds = new Map<string, number>();

        subject.topics.forEach((topic) => {
          const prereq = topic.prerequisite ? (topicIds.get(topic.prerequisite) ?? null) : null;
          const topicId = findTopic(db, subjectId, topic.slug) ?? createNodeIn(db, null, { parentId: subjectId, nodeType: 'topico', slug: topic.slug, name: topic.name, description: topic.description });
          ensureStageIn(db, pathId, sectionId, topicId, { requires: prereq === null ? [] : [prereq] });
          topicIds.set(topic.slug, topicId);
          result.topics++;

          topic.lessons.forEach((lesson, li) => {
            const existing = findLesson.get(topicId, lesson.slug) as { id: number; cms_locked: number } | undefined;
            if (existing?.cms_locked === 1) {
              result.skippedCmsLessons++;
              for (const q of lesson.questions) seenKeys.add(q.key);
              return;
            }
            const lessonId = (upsertLesson.get(topicId, lesson.slug, lesson.title, lesson.summary, li + 1, lesson.xpReward ?? 20) as unknown as IdRow).id;
            result.lessons++;
            parkQuestions.run(lessonId);

            lesson.questions.forEach((q, qi) => {
              // Questão que o CMS já levou para uma lição travada (ex.: movida) não volta ao lugar antigo.
              if ((questionLock.get(q.key) as { cms_locked: number } | undefined)?.cms_locked === 1) {
                seenKeys.add(q.key);
                return;
              }
              const questionId = (upsertQuestion.get(q.key, lessonId, qi + 1, q.prompt, q.explanation, q.difficulty, q.source) as unknown as IdRow).id;
              seenKeys.add(q.key);
              result.questions++;
              clearCorrect.run(questionId);
              trimOptions.run(questionId, q.options.length);
              q.options.forEach((label, oi) => upsertOption.run(questionId, oi, label, oi === q.correct ? 1 : 0));
              syncBaseline(db, 'question', questionId);
            });
            syncBaseline(db, 'lesson', lessonId);
            placeLessonIn(db, lessonId, null);
          });
        });
      });
    });

    // Questões em lições travadas pelo CMS (inclui as criadas nele, que sempre travam a lição)
    // não são "órfãs" do seed.
    const all = db
      .prepare('SELECT q.key FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE l.cms_locked = 0')
      .all() as { key: string }[];
    result.orphanedQuestionKeys = all.map((r) => r.key).filter((k) => !seenKeys.has(k));
  });

  return result;
}
