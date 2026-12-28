import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { matchPath } from '../src/web/admin/match-path';
import { summarize } from '../src/web/admin/labels';
import { approveBlockedReason, availableActions, type RevisionStatus } from '../src/web/admin/workflow';
import { permissionsFor } from '../src/server/modules/admin/permissions';
import type { Role } from '../src/shared/api';

const who = (role: Role, userId = 1) => ({ userId, permissions: new Set<string>(permissionsFor(role)) });
const acts = (role: Role, status: RevisionStatus, authorId: number | null, userId = 1) => availableActions(who(role, userId), { status, authorId }).sort();

describe('ações do fluxo editorial na interface (espelham o servidor)', () => {
  it('rascunho: autor edita/envia/descarta; revisor não escreve; outro editor não descarta rascunho alheio', () => {
    assert.deepEqual(acts('editor', 'draft', 1), ['discard', 'edit', 'submit']);
    assert.deepEqual(acts('editor', 'draft', 2), ['edit', 'submit']);
    assert.deepEqual(acts('admin', 'draft', 2), ['discard', 'edit', 'submit']);
    assert.deepEqual(acts('reviewer', 'draft', 2), []);
    assert.deepEqual(acts('student', 'draft', 1), []);
  });
  it('em revisão: ninguém aprova o que editou; editor nunca aprova; revisor pode devolver', () => {
    assert.deepEqual(acts('reviewer', 'in_review', 2), ['approve', 'return']);
    assert.deepEqual(acts('reviewer', 'in_review', 1), ['return']);
    assert.deepEqual(acts('admin', 'in_review', 1), ['return'], 'admin que escreveu também não aprova');
    assert.deepEqual(acts('editor', 'in_review', 2), []);
  });
  it('aprovado: só quem publica publica; revisor ainda pode devolver', () => {
    assert.deepEqual(acts('admin', 'approved', 2), ['publish', 'return']);
    assert.deepEqual(acts('reviewer', 'approved', 2), ['return']);
    assert.deepEqual(acts('editor', 'approved', 2), []);
  });
  it('estados finais não oferecem ação', () => {
    for (const st of ['published', 'superseded', 'discarded'] as const) assert.deepEqual(acts('superadmin', st, 2), [], st);
  });
  it('professor: escreve e envia, mas nunca revisa nem publica', () => {
    assert.deepEqual(acts('teacher', 'draft', 1), ['discard', 'edit', 'submit']);
    assert.deepEqual(acts('teacher', 'in_review', 2), []);
  });
  it('explica por que não pode aprovar o próprio conteúdo (só nesse caso)', () => {
    assert.match(approveBlockedReason(who('reviewer', 1), { status: 'in_review', authorId: 1 }) ?? '', /outra pessoa/);
    assert.equal(approveBlockedReason(who('reviewer', 1), { status: 'in_review', authorId: 2 }), null);
    assert.equal(approveBlockedReason(who('reviewer', 1), { status: 'draft', authorId: 1 }), null);
    assert.equal(approveBlockedReason(who('editor', 1), { status: 'in_review', authorId: 1 }), null, 'quem nem revisa não recebe a dica');
  });
});

describe('utilitários do painel', () => {
  it('matchPath casa parâmetros, rejeita tamanhos diferentes e escapes inválidos', () => {
    assert.deepEqual(matchPath('/admin/revisoes/:id', '/admin/revisoes/42'), { id: '42' });
    assert.deepEqual(matchPath('/admin/questoes/:id/editar', '/admin/questoes/7/editar'), { id: '7' });
    assert.equal(matchPath('/admin/revisoes/:id', '/admin/revisoes'), null);
    assert.equal(matchPath('/admin/revisoes/:id', '/admin/outra/42'), null);
    assert.equal(matchPath('/admin/revisoes/:id', '/admin/revisoes/%E0%A4%A'), null);
  });
  it('summarize usa enunciado ou título, trunca e nunca devolve vazio', () => {
    assert.equal(summarize({ prompt: 'Qual?' }), 'Qual?');
    assert.equal(summarize({ title: 'Aula' }), 'Aula');
    assert.equal(summarize({}), '(sem título)'); assert.equal(summarize({ prompt: '   ' }), '(sem título)');
    const long = summarize({ prompt: 'x'.repeat(200) }, 20); assert.equal(long.length, 20); assert.ok(long.endsWith('…'));
  });
});
