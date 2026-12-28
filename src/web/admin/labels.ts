import type { Role } from '../../shared/api';
import type { RevisionStatus } from './workflow';

export const STATUS_LABEL: Record<RevisionStatus, string> = {
  draft: 'Rascunho', in_review: 'Em revisão', approved: 'Aprovado', published: 'Publicado', superseded: 'Substituído', discarded: 'Descartado',
};
export const ROLE_LABEL: Record<Role, string> = {
  student: 'Estudante', teacher: 'Professor', reviewer: 'Revisor', editor: 'Editor', admin: 'Administrador', superadmin: 'Superadministrador',
};
export const DIFFICULTY_LABEL = { facil: 'Fácil', medio: 'Médio', dificil: 'Difícil' } as const;
export const ORIGIN_LABEL = { authorial: 'Autoral', official: 'Prova oficial', adapted: 'Adaptada de prova' } as const;
export const TYPE_LABEL = { lesson: 'Aula', question: 'Questão', exam: 'Simulado' } as const;

export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}
/** Resumo de uma revisão para listas: enunciado da questão ou título da aula, truncado. */
export function summarize(data: Record<string, unknown>, max = 90): string {
  const t = typeof data['prompt'] === 'string' ? data['prompt'] : typeof data['title'] === 'string' ? data['title'] : '(sem título)';
  const s = t.trim() || '(sem título)';
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Ações da auditoria em português. Um teste garante que toda ação gravada pelo servidor está aqui. */
export const ACTION_LABEL: Record<string, string> = {
  'content.draft_create': 'Criou rascunho', 'content.draft_update': 'Editou rascunho', 'content.submit': 'Enviou para revisão', 'content.approve': 'Aprovou', 'content.return': 'Devolveu para ajuste',
  'content.publish': 'Publicou', 'content.discard': 'Descartou rascunho', 'content.archive': 'Arquivou', 'content.restore': 'Restaurou', 'question_report.resolve': 'Encerrou avisos de alunos',
  'import.questions': 'Importou questões', 'export.questions': 'Exportou questões', 'media.upload': 'Enviou imagem', 'package.upload': 'Enviou pacote', 'package.import': 'Importou pacote', 'package.path_apply': 'Aplicou trilha de pacote', 'package.path_undo': 'Desfez trilha de pacote', 'goal.create': 'Criou objetivo', 'audio.upload': 'Enviou áudio', 'package.map': 'Ligou assunto de pacote', 'package.reject': 'Recusou pacote', 'package.reopen': 'Reabriu pacote',
  'source.upload': 'Enviou material', 'source.reprocess': 'Pediu novo processamento de material', 'source.reject': 'Rejeitou material', 'source.reopen': 'Reabriu material',
  'element.edit': 'Corrigiu item de material', 'element.restore': 'Desfez correção de item', 'element.split': 'Separou item de material', 'element.merge': 'Uniu itens de material', 'element.classify': 'Classificou item de material', 'element.duplicate': 'Decidiu sobre duplicata',
  'element.approve': 'Aprovou item de material', 'element.reject': 'Rejeitou item de material', 'element.reopen': 'Reabriu item de material', 'element.send': 'Transformou item em rascunho',
  'terms.approve': 'Conferiu termos do dicionário', 'terms.add': 'Incluiu termo no dicionário', 'terms.remove': 'Removeu termo do dicionário', 'rule.save': 'Salvou regra de classificação', 'rule.status': 'Mudou estado de regra', 'engine.settings': 'Mudou ajustes do classificador', 'ai.generate': 'Gerou rascunhos com IA',
  'bank.create': 'Cadastrou banco de questões', 'bank.rights': 'Mudou direitos do banco', 'reference.create': 'Cadastrou referência', 'reference.verify': 'Verificou referência', 'legal.update': 'Atualizou vigência de lei',
  'structure.subject_create': 'Criou disciplina', 'structure.topic_create': 'Criou tópico', 'backup.create': 'Criou backup', 'billing.price_publish': 'Publicou preço',
  'curriculum.create': 'Criou elemento curricular', 'curriculum.update': 'Editou elemento curricular', 'curriculum.move': 'Moveu elemento curricular', 'curriculum.publish': 'Publicou elemento curricular', 'curriculum.unpublish': 'Voltou elemento curricular a rascunho', 'curriculum.archive': 'Arquivou elemento curricular',
  'content.link': 'Associou conteúdo a outro assunto', 'content.unlink': 'Desfez associação de conteúdo',
  'relation.create': 'Sugeriu relação entre assuntos', 'relation.confirm': 'Confirmou relação entre assuntos', 'relation.remove': 'Removeu relação entre assuntos',
  'path.create': 'Criou trilha', 'path.update': 'Reorganizou trilha', 'path.publish': 'Publicou trilha', 'path.unpublish': 'Voltou trilha a rascunho', 'path.archive': 'Arquivou trilha',
  'user.create': 'Criou conta da equipe', 'user.disable': 'Desativou conta', 'user.enable': 'Reativou conta', 'user.reset_password': 'Gerou nova senha', 'user.role_change': 'Mudou papel', 'user.subjects_set': 'Definiu disciplinas do professor',
  'user.superadmin_create': 'Criou superadministrador', 'user.superadmin_promote': 'Promoveu a superadministrador',
};
export const TARGET_LABEL: Record<string, string> = {
  element: 'Item de material', package: 'Pacote', audio: 'Áudio', goal: 'Objetivo', rule: 'Regra de classificação',
  cms_question: 'Revisão de questão', cms_lesson: 'Revisão de aula', cms_exam: 'Revisão de simulado', question: 'Questão', lesson: 'Aula', exam: 'Simulado', user: 'Conta', bank: 'Banco', reference: 'Referência',
  media: 'Imagem', source: 'Documento', subject: 'Disciplina', topic: 'Tópico', import_batch: 'Lote', ai_job: 'Geração', curriculum_node: 'Elemento curricular', node_relation: 'Relação', learning_path: 'Trilha', price: 'Preço',
};
