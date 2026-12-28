// Formato de autoria do conteúdo. Fica em TypeScript para o compilador pegar erros de
// estrutura; o validador (validate.ts) pega os erros de conteúdo.

export type Difficulty = 'facil' | 'medio' | 'dificil';

export interface QuestionSeed {
  /** Identificador estável e único em todo o banco (ex.: 'mat.razao.escala.q1'). Nunca mude. */
  key: string;
  prompt: string;
  /** Texto de cada alternativa, na ordem exibida. */
  options: string[];
  /** Índice (base 0) da alternativa correta em `options`. */
  correct: number;
  /** Mostrada após a resposta: explica o acerto E o erro mais comum. */
  explanation: string;
  difficulty: Difficulty;
  /** Origem da questão. Obrigatório para rastreabilidade (autoral, INEP 2023, etc.). */
  source: string;
}

export interface LessonSeed {
  slug: string;
  title: string;
  summary: string;
  xpReward?: number;
  questions: QuestionSeed[];
}

export interface TopicSeed {
  slug: string;
  name: string;
  description: string;
  /** Slug de outro tópico da MESMA disciplina, anterior a este. Sem valor = sempre liberado. */
  prerequisite?: string;
  lessons: LessonSeed[];
}

export interface SubjectSeed {
  slug: string;
  name: string;
  topics: TopicSeed[];
}

export interface GoalSeed {
  slug: string;
  name: string;
  description: string;
  /** false = aparece como "em breve" e não pode ser escolhido. */
  available: boolean;
  subjects: SubjectSeed[];
}
