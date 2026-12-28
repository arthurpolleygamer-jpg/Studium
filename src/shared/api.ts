// Tipos da API compartilhados entre servidor e front-end.
// Regra: nunca importe nada de `src/server` ou `src/web` aqui.

import type { Interaction, InteractionResponse, PublicInteraction } from './interactions';
import type { Scene } from './scene';
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: { field: string; message: string }[];
  };
}

export type Role = 'student' | 'teacher' | 'reviewer' | 'editor' | 'admin' | 'superadmin';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  timezone: string;
  role: Role;
  /** Conta de equipe com senha temporária: só pode trocar a senha até concluir. */
  mustChangePassword: boolean;
}

export interface AuthResponse {
  user: AuthUser;
}

// ---- Objetivos e catálogo --------------------------------------------------------------

export type DailyMinutes = 5 | 10 | 20;

export interface GoalSummary {
  id: number;
  slug: string;
  name: string;
  description: string;
  /** false = "em breve": aparece na lista mas não pode ser escolhido. */
  available: boolean;
}

export interface UserGoal {
  goal: GoalSummary;
  dailyMinutes: DailyMinutes;
  /** Meta diária traduzida em questões (ver DAILY_QUESTION_TARGET no servidor). */
  dailyQuestionTarget: number;
  /** YYYY-MM-DD ou null. */
  examDate: string | null;
  /** Dias de calendário até a prova (no fuso do usuário); null se não há data. Pode ser 0. */
  daysUntilExam: number | null;
}

export interface LessonSummary {
  id: number;
  slug: string;
  title: string;
  summary: string;
  position: number;
  questionCount: number;
  xpReward: number;
  /** false = opcional: dá XP, mas não trava a sequência nem conta para completar a estrela. */
  required: boolean;
  /** Lição de prática (atividade). Ausente = aula. */
  activity?: boolean;
  /** Tem animação ou áudio: vale abrir a aula antes das questões. */
  media?: boolean;
}

export interface TopicSummary {
  id: number;
  slug: string;
  name: string;
  description: string;
  position: number;
  /** Estrelas da trilha que precisam ser concluídas antes desta (vazio = livre). */
  prerequisites: { id: number; slug: string; name: string }[];
  /** Grupo imediatamente acima do tópico na árvore; null = direto na matéria. */
  unit: UnitSummary | null;
  lessons: LessonSummary[];
}

export interface UnitSummary { slug: string; name: string }
export interface AreaSummary { slug: string; name: string }

export interface SubjectSummary {
  id: number;
  slug: string;
  name: string;
  position: number;
  area: AreaSummary | null;
  topics: TopicSummary[];
}

// ---- XP, trilha e lições ---------------------------------------------------------------

export interface XpSummary {
  totalXp: number;
  level: number;
  /** XP acumulado dentro do nível atual. */
  xpIntoLevel: number;
  /** Tamanho do nível atual em XP (para desenhar a barra: xpIntoLevel / xpForNextLevel). */
  xpForNextLevel: number;
  rank: string;
  nextRank: { name: string; xpNeeded: number } | null;
}

export type LessonStatus = 'locked' | 'available' | 'completed';
/** 'mastered' = CONCLUÍDO (todas as lições obrigatórias feitas). Não é domínio: esse vem de /api/mastery. */
export type TopicStatus = 'locked' | 'available' | 'in_progress' | 'mastered';

export interface TrailLesson extends LessonSummary {
  status: LessonStatus;
  /** Melhor percentual de acertos já obtido (0 a 100), ou null se nunca tentou. */
  bestPercent: number | null;
}

export interface TrailTopic extends Omit<TopicSummary, 'lessons'> {
  status: TopicStatus;
  completedLessons: number;
  totalLessons: number;
  /** Concluído, mas com revisão vencida: a estrela perde brilho até a revisão ser feita. Preenchido por /api/trail. */
  fading?: boolean;
  lessons: TrailLesson[];
}

export interface TrailSubject extends Omit<SubjectSummary, 'topics'> {
  topics: TrailTopic[];
}

export interface NextLesson {
  lessonId: number;
  lessonTitle: string;
  topicName: string;
  subjectName: string;
  /** Lições concluídas e total do tópico (anel de progresso). */
  topicCompleted: number;
  topicTotal: number;
  /** true se já há tentativa aberta (o aluno retoma de onde parou). */
  resuming: boolean;
}

export interface TrailResponse {
  goal: GoalSummary;
  subjects: TrailSubject[];
  next: NextLesson | null;
  xp: XpSummary;
  /** Todas as matérias do objetivo, na ordem das áreas. `ready` = já tem lição publicada. */
  map: { area: AreaSummary; subjects: { slug: string; name: string; ready: boolean }[] }[];
}

export interface AttemptQuestion {
  id: number;
  position: number;
  prompt: string;
  difficulty: 'facil' | 'medio' | 'dificil';
  /** Questão escrita com ajuda de IA (e revisada por pessoas). A interface deve informar isso ao estudante. */
  aiAssisted: boolean;
  /** Uma imagem por questão; `prompt` pode marcar o lugar com uma linha "[imagem]". Textos em Markdown com fórmulas: SANITIZAR ao exibir. */
  image: { url: string; alt: string } | null;
  options: { position: number; label: string }[];
  /** Presente quando não é múltipla escolha (e então `options` é vazio). Nunca traz o gabarito. */
  interaction?: PublicInteraction;
}

export interface AnswerFeedback {
  questionId: number;
  /** Múltipla escolha: posições marcada e correta. Nos outros tipos, -1 (veja `response` e `solution`). */
  selectedPosition: number;
  correct: boolean;
  correctPosition: number;
  /** Outros tipos: o que a pessoa respondeu, o gabarito e a nota de 0 a 1 (acerto parcial). */
  response?: InteractionResponse; solution?: Interaction; score?: number;
  /** Discursiva: falta a pessoa comparar com o modelo e dizer como foi. */
  pending?: boolean;
  explanation: string;
  xpEarned: number;
  /** true quando a resposta já havia sido registrada (reenvio): nada mudou. */
  alreadyAnswered: boolean;
}

export interface AttemptStart {
  attemptId: number;
  lesson: { id: number; title: string; topicName: string; subjectName: string };
  passPercent: number;
  questions: AttemptQuestion[];
  /** Respostas já dadas (ao retomar uma tentativa aberta). */
  answered: AnswerFeedback[];
}

export interface AttemptResult {
  attemptId: number;
  lessonId: number;
  correct: number;
  total: number;
  percent: number;
  passed: boolean;
  passPercent: number;
  xp: { answers: number; lessonBonus: number; total: number };
  summary: XpSummary;
  leveledUp: boolean;
  /** Tópicos concluídos nesta tentativa (estrela acesa). */
  starsLit: { slug: string; name: string }[];
  /** Tópicos que acabaram de ser liberados. */
  unlocked: { slug: string; name: string }[];
  /** Ids das questões erradas (irão para a revisão). */
  mistakeQuestionIds: number[];
  next: NextLesson | null;
}

export interface ReviewItem {
  question: AttemptQuestion;
  /** Estabilidade estimada da memória do item, em dias (dias até a chance de lembrar cair a 90%). */
  stabilityDays: number;
  dueDate: string;
  topicName: string;
}

export interface ReviewQueue {
  /** Hoje, no fuso do aluno. */
  date: string;
  /** Total vencido (pode ser maior que `items`, que é limitado por sessão). */
  dueCount: number;
  items: ReviewItem[];
  /** Ajuste individual dos intervalos, estimado das revisões do próprio aluno. */
  personalization: { multiplier: number; observations: number; active: boolean; targetRetention: number };
}

export interface ReviewFeedback extends AnswerFeedback {
  stabilityDays: number;
  /** Dias até a próxima revisão. */
  intervalDays: number;
  /** Quando a questão volta a aparecer. */
  nextDueDate: string;
}

export interface TodayResponse {
  date: string;
  timezone: string;
  goal: { name: string; daysUntilExam: number | null };
  /** `freezes`: folgas guardadas (0–2); `daysToNextFreeze`: null se já tem o máximo; `frozen`: dias da sequência atual cobertos por folga. */
  streak: { current: number; longest: number; activeToday: boolean; freezes: number; daysToNextFreeze: number | null; frozen: string[] };
  /** Semana de segunda a domingo que contém hoje (no fuso do aluno). */
  week: { date: string; studied: boolean; frozen: boolean; isToday: boolean; future: boolean }[];
  daily: { target: number; done: number; reached: boolean };
  reviewsDue: number;
  /** Simulado em andamento (o tempo está correndo), se houver. */
  openExam: OpenExam | null;
  next: NextLesson | null;
  xp: XpSummary;
}

/** Autoavaliação opcional do aluno ao responder. Sinal fraco, informado pelo cliente. */
export type Confidence = 'chute' | 'duvida' | 'certeza';

/** Sinais opcionais enviados junto com uma resposta (não verificados pelo servidor). */
export interface AnswerSignals {
  confidence?: Confidence;
  /** Tempo de tela até responder, em ms, medido pelo cliente (0 a 3 600 000). */
  elapsedMs?: number;
}

export type MasteryState = 'sem_evidencia' | 'fragil' | 'em_desenvolvimento' | 'consolidado';
export type Difficulty = 'facil' | 'medio' | 'dificil';

export interface TopicMastery {
  topicId: number;
  slug: string;
  name: string;
  subjectSlug: string;
  subjectName: string;
  state: MasteryState;
  /** Por que o tópico está neste estado: cada regra que decidiu, em linguagem simples. */
  reasons: string[];
  evidence: {
    /** Respostas registradas (todas). */
    answers: number;
    /** Repetições da mesma questão no mesmo dia: registradas, mas não contam como evidência. */
    repeatsIgnored: number;
    distinctQuestions: number;
    /** Questões no banco do tópico (cobertura da evidência). */
    bankSize: number;
    correct: number;
    studyDays: number;
  };
  /** null enquanto não há evidência suficiente: nunca se inventa um número. */
  estimate: {
    observedAccuracy: number;
    /** Acerto descontado o chute esperado (25% com 4 alternativas, 20% com 5), sem margem de incerteza. */
    correctedPoint: number;
    /** Limite inferior (95%) do acerto descontado o chute: a estimativa conservadora. */
    conservative: number;
  } | null;
  byDifficulty: Record<Difficulty, { answers: number; correct: number }>;
  recent: { accuracy: number | null; lastDaysAccuracy: number[] };
  recurrence: { openErrors: number; recurrentQuestions: number };
  recency: { lastContactDate: string | null; daysSinceContact: number | null; dueNow: number; overdue: number; estimatedRetention: number | null };
}

export interface MasteryResponse {
  version: string;
  date: string;
  summary: Record<MasteryState, number>;
  topics: TopicMastery[];
}

// ---- Administração -----------------------------------------------------------------------

export interface AdminMe {
  user: AuthUser;
  permissions: string[];
}

export interface AdminUserSummary {
  id: number;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  mustChangePassword: boolean;
  createdAt: string;
}

export interface AdminUserList {
  total: number;
  users: AdminUserSummary[];
}

/** A senha temporária só aparece nesta resposta; não é guardada em claro em lugar nenhum. */
export interface StaffCredentials {
  user: AdminUserSummary;
  temporaryPassword: string;
}

export interface AuditEntry {
  id: number;
  actor: string;
  action: string;
  targetType: string | null;
  targetId: number | null;
  detail: Record<string, unknown> | null;
  at: string;
}

// ---- Conteúdo de aula (aluno) ------------------------------------------------------------

export interface LessonContentBlock {
  kind: 'text' | 'example' | 'callout' | 'image' | 'audio' | 'animation';
  /** Markdown (a interface DEVE sanitizar ao renderizar) ou legenda da imagem. */
  body: string;
  image: { url: string; alt: string } | null;
  audio?: { title: string; /** nulo: a voz do aparelho lê `body` */ url: string | null };
  scene?: Scene;
}
export interface LessonContent {
  id: number;
  title: string;
  summary: string;
  blocks: LessonContentBlock[];
}

/** Atividade do aluno: questões respondidas por dia (zeros incluídos) e totais de sempre. */
export interface ActivityResponse {
  date: string;
  days: { date: string; answers: number }[];
  totals: { answers: number; studyDays: number };
}

/** Planos (público). `salesOpen` é a decisão do SERVIDOR; a tela nunca deduz sozinha se pode vender. */
export type BillingInterval = 'month' | 'year';
export type PlanFeature = 'exams' | 'ai_tutor' | 'advanced_stats';
export interface PlansResponse {
  sandbox: boolean | null; paymentsEnabled: boolean; provisional: boolean; salesOpen: boolean;
  /** recursos que já funcionam de verdade; os demais aparecem como "em desenvolvimento" */
  availableFeatures: PlanFeature[];
  plans: { slug: 'free' | 'plus'; name: string; features: PlanFeature[]; aiRequestsPerDay: number; prices: { interval: BillingInterval; amountCents: number; currency: 'BRL' }[] }[];
}
export interface EntitlementsResponse {
  plan: 'free' | 'plus'; planName: string; features: PlanFeature[];
  aiQuota: { limit: number; used: number; remaining: number; resetsAt: string };
  subscription: { status: 'pending' | 'active' | 'past_due' | 'canceled' | 'expired'; planSlug: 'plus'; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
}
export interface CheckoutResponse { checkoutUrl: string; sandbox: boolean; price: { interval: BillingInterval; amountCents: number; currency: 'BRL' } }

export const REPORT_REASONS = ['wrong_answer', 'unclear', 'typo', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
/** Avisos em aberto de uma questão, para a equipe. Não identifica quem avisou. */
export interface QuestionReportGroup { questionId: number; prompt: string; lessonTitle: string; subjectName: string; /** maior id visto: envie de volta ao resolver */ upTo: number; reports: { reason: ReportReason; note: string; day: string }[] }

/** Uma questão errada numa tentativa CONCLUÍDA, com a resposta certa e a explicação. */
export interface Mistake { questionId: number; prompt: string; image: { url: string; alt: string } | null; selected: string; correct: string; explanation: string }

// ---- Simulados (estudante) ---------------------------------------------------------------
export interface ExamListItem {
  id: number; title: string; description: string; durationMinutes: number; questionCount: number;
  open: { attemptId: number; deadlineAt: string } | null;
  /** Provas entregues, da mais recente para a mais antiga. */
  history: { attemptId: number; finishedAt: string; correct: number; total: number }[];
}
/** `locked`: exige o plano Plus (só quando é possível assinar). */
export interface ExamsResponse { locked: boolean; items: ExamListItem[] }
export interface OpenExam { attemptId: number; title: string; deadlineAt: string }
export interface ExamSession {
  attemptId: number; title: string; deadlineAt: string;
  /** Hora do servidor: a tela mede o tempo restante a partir daqui, não do relógio do aparelho. */
  serverNow: string;
  questions: AttemptQuestion[]; answers: { questionId: number; position: number | null; response?: InteractionResponse | null; flagged: boolean }[];
}
export interface ExamResult {
  attemptId: number; examId: number; title: string; correct: number; total: number; blank: number; annulled: number; percent: number; timeout: boolean; secondsUsed: number; finishedAt: string; xpEarned: number;
  subjects: { name: string; correct: number; total: number }[];
  items: { questionId: number; prompt: string; image: { url: string; alt: string } | null; selected: string | null; correct: string; explanation: string; status: 'right' | 'wrong' | 'blank' | 'annulled' }[];
}
export type ExamAttemptResponse = { state: 'open'; session: ExamSession } | { state: 'finished'; result: ExamResult };
