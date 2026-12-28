import type { Db } from '../../db/connection';

const KIND = "CASE t.kind WHEN 'lesson' THEN 'lição' WHEN 'review' THEN 'revisão' WHEN 'exam' THEN 'simulado' ELSE t.kind END";

/** Tudo o que o STUDIUM guarda sobre a pessoa, em formato legível por máquina. Nunca inclui hash de senha nem token de sessão. */
export function exportUserData(db: Db, userId: number, at: string) {
  const all = (sql: string) => db.prepare(sql).all(userId) as Record<string, unknown>[];
  return {
    formato: 'studium.meus-dados.v2', geradoEm: at,
    conta: all('SELECT id, name AS nome, email, timezone AS fusoHorario, role AS papel, created_at AS criadaEm FROM users WHERE id = ?')[0],
    sessoes: all('SELECT created_at AS iniciadaEm, expires_at AS expiraEm FROM sessions WHERE user_id = ? ORDER BY id'),
    objetivos: all('SELECT g.name AS objetivo, ug.daily_minutes AS minutosPorDia, ug.exam_date AS dataDaProva, ug.active AS ativo, ug.created_at AS criadoEm FROM user_goals ug JOIN goals g ON g.id = ug.goal_id WHERE ug.user_id = ? ORDER BY ug.created_at'),
    diasDeEstudo: all('SELECT day AS dia, answers AS respostas FROM study_days WHERE user_id = ? ORDER BY day'),
    progressoNasLicoes: all('SELECT l.title AS licao, p.best_percent AS melhorPercentual, p.attempts AS tentativas, p.completed_at AS concluidaEm FROM user_lesson_progress p JOIN lessons l ON l.id = p.lesson_id WHERE p.user_id = ? ORDER BY l.id'),
    tentativas: all(`SELECT t.id, ${KIND} AS atividade, COALESCE(l.title, e.title) AS titulo, t.local_date AS dia, t.started_at AS iniciadaEm, t.deadline_at AS prazo, t.finished_at AS concluidaEm, t.finish_reason AS encerramento, t.correct_count AS acertos, t.total, t.passed AS aprovado, t.xp_answers AS xpRespostas, t.xp_bonus AS xpBonus
      FROM attempts t LEFT JOIN lessons l ON l.id = t.lesson_id LEFT JOIN exams e ON e.id = t.exam_id WHERE t.user_id = ? ORDER BY t.id`),
    // Em prova ainda aberta, "correta" e "comentario" saem vazios: não foram corrigidas.
    respostas: (all(`SELECT a.attempt_id AS tentativa, ${KIND} AS atividade, COALESCE(json_extract(v.data, '$.prompt'), q.prompt) AS questao, a.question_version AS versaoDaQuestao, a.format AS formato, a.response AS resposta, COALESCE(json_extract(v.data, '$.options[' || json_extract(a.response, '$.position') || ']'), o.label) AS alternativaEscolhida, a.is_correct AS correta, a.score AS nota, a.feedback AS comentario,
        a.difficulty AS dificuldade, a.confidence AS confianca, a.elapsed_ms AS tempoMs, a.flagged AS marcadaParaRever, a.xp_earned AS xp, a.local_date AS dia, a.answered_at AS respondidaEm, r.due_date_after AS proximaRevisao
      FROM answers a JOIN attempts t ON t.id = a.attempt_id JOIN questions q ON q.id = a.question_id LEFT JOIN answer_reviews r ON r.answer_id = a.id
      LEFT JOIN cms_revisions v ON v.entity_type = 'question' AND v.entity_id = a.question_id AND v.published_version = a.question_version AND v.status IN ('published', 'superseded')
      LEFT JOIN question_options o ON a.format = 'multiple_choice' AND o.question_id = a.question_id AND o.position = json_extract(a.response, '$.position') WHERE a.user_id = ? ORDER BY a.id`)).map((r) => ({ ...r, resposta: r.resposta === null ? null : JSON.parse(String(r.resposta)) })),
    filaDeRevisao: all('SELECT q.prompt AS questao, r.stability AS estabilidadeDias, r.interval_days AS intervaloDias, r.due_date AS proximaRevisao, r.lapses AS esquecimentos, r.reps AS repeticoes, r.last_reviewed_on AS ultimaRevisao FROM review_items r JOIN questions q ON q.id = r.question_id WHERE r.user_id = ? ORDER BY r.due_date'),
    observacoesDeMemoria: all('SELECT q.prompt AS questao, s.local_date AS dia, s.elapsed_days AS diasDesdeUltima, s.stability_before AS estabilidadeAntes, s.retrievability AS chanceEstimadaDeLembrar, s.is_correct AS correta FROM srs_observations s JOIN questions q ON q.id = s.question_id WHERE s.user_id = ? ORDER BY s.id'),
    xp: all('SELECT kind AS motivo, amount AS pontos, created_at AS em FROM xp_events WHERE user_id = ? ORDER BY id'),
    usoDeRecursos: all('SELECT feature AS recurso, period AS dia, used AS usos FROM quota_usage WHERE user_id = ? ORDER BY period'),
    avisosSobreQuestoes: all('SELECT q.prompt AS questao, r.reason AS motivo, r.note AS texto, r.created_at AS enviadoEm, r.resolved_at AS resolvidoEm FROM question_reports r JOIN questions q ON q.id = r.question_id WHERE r.user_id = ? ORDER BY r.id'),
    disciplinasAtribuidas: all('SELECT s.name AS disciplina FROM teacher_subjects t JOIN subjects s ON s.id = t.subject_id WHERE t.user_id = ? ORDER BY s.id'),
    assinaturas: all('SELECT s.plan_slug AS plano, p.interval AS periodicidade, p.amount_cents AS precoCentavos, p.currency AS moeda, s.status AS situacao, s.current_period_end AS fimDoPeriodo, s.cancel_at_period_end AS canceladaNoFim, s.provider AS provedor, s.checkout_ref AS referenciaCheckout, s.provider_sub_ref AS referenciaAssinatura, s.created_at AS criadaEm FROM subscriptions s JOIN prices p ON p.id = s.price_id WHERE s.user_id = ? ORDER BY s.id'),
  };
}
