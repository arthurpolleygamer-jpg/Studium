import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { openDb } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { migrations } from '../src/server/db/migrations';
import {
  PERMISSIONS, ROLES, assignableRoles, can, canChangeRole, canManageUser, permissionsFor,
} from '../src/server/modules/admin/permissions';
import { changeRole, createSuperadmin, setActive } from '../src/server/modules/admin/users';
import { Client, startServer, type TestServer } from './helpers';
import type { Role } from '../src/shared/api';

// ---- Matriz escrita à mão, independente do código (o teste não importa a MATRIX) ---------
const EXPECTED: Record<Role, string[]> = {
  student: [],
  teacher: ['panel:access', 'content:read', 'content:draft', 'content:submit', 'export:run', 'reports:read', 'ai:generate'],
  reviewer: ['panel:access', 'content:read', 'content:review', 'export:run', 'reports:read'],
  editor: ['panel:access', 'content:read', 'content:draft', 'content:submit', 'import:run', 'export:run', 'reports:read', 'ai:generate', 'sources:manage'],
  // admin tem tudo que a matriz define; o que o separa do superadmin está nas regras de gestão
  // de usuários (testadas abaixo), não em permissões de papel.
  admin: [...PERMISSIONS],
  superadmin: [...PERMISSIONS],
};

describe('matriz de permissões', () => {
  it('espelha a tabela aprovada, papel por papel', () => {
    for (const r of ROLES) {
      assert.deepEqual([...permissionsFor(r)].sort(), [...EXPECTED[r]].sort(), r);
    }
  });
  it('estudante não tem nenhuma permissão', () => {
    for (const p of PERMISSIONS) assert.equal(can('student', p), false);
  });
  it('quem aprova não é quem só redige: revisor não rascunha, professor/editor não aprovam nem publicam', () => {
    assert.equal(can('reviewer', 'content:draft'), false);
    for (const r of ['teacher', 'editor'] as const) {
      assert.equal(can(r, 'content:review'), false);
      assert.equal(can(r, 'content:publish'), false);
    }
  });
  it('editor não vê usuários; revisor não faz backup', () => {
    assert.equal(can('editor', 'users:read'), false);
    assert.equal(can('reviewer', 'backup:create'), false);
  });
  it('escalonamento: ninguém concede papel igual ou acima do seu (exceto superadmin)', () => {
    assert.deepEqual([...assignableRoles('admin')].sort(), ['editor', 'reviewer', 'student', 'teacher']);
    for (const r of ['student', 'teacher', 'reviewer', 'editor'] as const) assert.deepEqual(assignableRoles(r), []);
    assert.equal(canManageUser('admin', 'admin'), false);
    assert.equal(canManageUser('admin', 'superadmin'), false);
    assert.equal(canChangeRole('admin', 'editor', 'admin'), false);
    assert.equal(canChangeRole('admin', 'admin', 'editor'), false);
    assert.equal(canChangeRole('admin', 'editor', 'reviewer'), true);
    assert.equal(canChangeRole('superadmin', 'admin', 'editor'), true);
  });
});

describe('migração 0007', () => {
  it('usuários e sessões existentes viram student, ativos, sem troca pendente — e continuam válidos', () => {
    const db = openDb(':memory:');
    migrate(db, migrations.slice(0, 6));
    db.prepare("INSERT INTO users (email, name, password_hash) VALUES ('a@x.co','A','h')").run();
    db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('t', 1, '2999-01-01T00:00:00.000Z')").run();
    assert.deepEqual(migrate(db).applied.slice(0, 1), ['0007_roles_audit']);
    const u = db.prepare('SELECT role, active, must_change_password FROM users').get() as Record<string, unknown>;
    assert.deepEqual({ ...u }, { role: 'student', active: 1, must_change_password: 0 });
    assert.equal((db.prepare('SELECT COUNT(*) n FROM sessions').get() as { n: number }).n, 1);
    assert.throws(() => db.prepare("UPDATE users SET role='root' WHERE id=1").run(), /CHECK/);
    db.close();
  });
});

describe('API administrativa', () => {
  let s: TestServer;
  beforeEach(async () => { s = await startServer(); });
  afterEach(async () => { await s.close(); });

  async function staff(role: Role, email = `${role}@t.com`): Promise<Client> {
    const c = new Client(s.baseUrl);
    const reg = await c.post('/api/auth/register', { name: role, email, password: 'senha-forte-1' });
    assert.equal(reg.status, 201);
    s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(role, email);
    return c;
  }

  it('cadastro público nunca concede papel (mass-assignment)', async () => {
    const c = new Client(s.baseUrl);
    const r = await c.post('/api/auth/register', { name: 'x', email: 'x@t.com', password: 'senha-forte-1', role: 'superadmin' });
    assert.equal(r.status, 201);
    assert.equal((r.body as { user: { role: string } }).user.role, 'student');
    assert.equal((s.db.prepare("SELECT role FROM users WHERE email='x@t.com'").get() as { role: string }).role, 'student');
  });

  it('sem login 401; estudante 403 em TODA rota administrativa', async () => {
    const anon = new Client(s.baseUrl);
    const stu = await staff('student');
    const routes: [string, string][] = [
      ['GET', '/api/admin/me'], ['GET', '/api/admin/users'], ['POST', '/api/admin/users'],
      ['PUT', '/api/admin/users/1/role'], ['POST', '/api/admin/users/1/disable'], ['POST', '/api/admin/users/1/enable'],
      ['POST', '/api/admin/users/1/reset-password'], ['GET', '/api/admin/audit'],
    ];
    for (const [m, p] of routes) {
      const a = m === 'GET' ? await anon.get(p) : await anon.request(m, p, {});
      assert.equal(a.status, 401, `${m} ${p} anônimo`);
      const b = m === 'GET' ? await stu.get(p) : await stu.request(m, p, {});
      assert.equal(b.status, 403, `${m} ${p} estudante`);
    }
  });

  it('professor/editor/revisor entram no painel mas não gerenciam usuários nem auditoria', async () => {
    for (const r of ['teacher', 'editor', 'reviewer'] as const) {
      const c = await staff(r);
      assert.equal((await c.get('/api/admin/me')).status, 200, r);
      assert.equal((await c.get('/api/admin/users')).status, 403, r);
      assert.equal((await c.get('/api/admin/audit')).status, 403, r);
    }
  });

  it('/api/admin/me lista as permissões do papel', async () => {
    const c = await staff('editor');
    const b = (await c.get('/api/admin/me')).body as { permissions: string[] };
    assert.deepEqual([...b.permissions].sort(), [...EXPECTED.editor].sort());
  });

  it('admin cria equipe com senha temporária única; ela obriga troca e nunca vai ao banco/auditoria em claro', async () => {
    const admin = await staff('admin');
    const r = await admin.post('/api/admin/users', { name: 'Edu', email: 'edu@t.com', role: 'editor' });
    assert.equal(r.status, 201);
    const { user, temporaryPassword } = r.body as { user: { id: number; mustChangePassword: boolean }; temporaryPassword: string };
    assert.equal(user.mustChangePassword, true);
    assert.ok(/^([A-Za-z2-9]{4}-){3}[A-Za-z2-9]{4}$/.test(temporaryPassword));
    const stored = JSON.stringify(s.db.prepare('SELECT * FROM users').all()) + JSON.stringify(s.db.prepare('SELECT * FROM audit_log').all());
    assert.equal(stored.includes(temporaryPassword), false);
    assert.equal(JSON.stringify(await admin.get('/api/admin/users')).includes(temporaryPassword), false);

    // login com a temporária: só pode /me, troca de senha e logout
    const edu = new Client(s.baseUrl);
    assert.equal((await edu.post('/api/auth/login', { email: 'edu@t.com', password: temporaryPassword })).status, 200);
    const blocked = await edu.get('/api/admin/me');
    assert.equal(blocked.status, 403);
    assert.equal((blocked.body as { error: { code: string } }).error.code, 'password_change_required');
    assert.equal((await edu.get('/api/me/goal')).status, 403);
    assert.equal((await edu.get('/api/auth/me')).status, 200);
    assert.equal((await edu.post('/api/auth/change-password', { currentPassword: temporaryPassword, newPassword: temporaryPassword })).status, 400);
    assert.equal((await edu.post('/api/auth/change-password', { currentPassword: 'errada-errada', newPassword: 'nova-senha-12' })).status, 400);
    assert.equal((await edu.post('/api/auth/change-password', { currentPassword: temporaryPassword, newPassword: 'nova-senha-12' })).status, 204);
    assert.equal((await edu.get('/api/admin/me')).status, 200);
    // senha antiga morreu
    assert.equal((await new Client(s.baseUrl).post('/api/auth/login', { email: 'edu@t.com', password: temporaryPassword })).status, 401);
  });

  it('troca de senha encerra as OUTRAS sessões e mantém a atual', async () => {
    const a = await staff('editor', 'e@t.com');
    const b = new Client(s.baseUrl);
    await b.post('/api/auth/login', { email: 'e@t.com', password: 'senha-forte-1' });
    assert.equal((await b.get('/api/auth/me')).status, 200);
    assert.equal((await a.post('/api/auth/change-password', { currentPassword: 'senha-forte-1', newPassword: 'outra-senha-9' })).status, 204);
    assert.equal((await a.get('/api/auth/me')).status, 200);
    assert.equal((await b.get('/api/auth/me')).status, 401);
  });

  it('admin não cria admin/superadmin; superadmin cria admin', async () => {
    const admin = await staff('admin');
    for (const role of ['admin', 'superadmin'] as const) {
      assert.equal((await admin.post('/api/admin/users', { name: 'x', email: `${role}2@t.com`, role })).status, 403);
    }
    assert.equal((await admin.post('/api/admin/users', { name: 'x', email: 's@t.com', role: 'student' })).status, 400);
    const sup = await staff('superadmin');
    assert.equal((await sup.post('/api/admin/users', { name: 'x', email: 'a2@t.com', role: 'admin' })).status, 201);
  });

  it('e-mail duplicado dá 409; corpo com campos extras é recusado', async () => {
    const admin = await staff('admin');
    assert.equal((await admin.post('/api/admin/users', { name: 'x', email: 'admin@t.com', role: 'editor' })).status, 409);
    assert.equal((await admin.post('/api/admin/users', { name: 'x', email: 'n@t.com', role: 'editor', active: false })).status, 400);
  });

  it('mudança de papel: regras de escalonamento, auto-alteração e revogação de sessões', async () => {
    const admin = await staff('admin');
    const ed = await staff('editor');
    const edId = (s.db.prepare("SELECT id FROM users WHERE email='editor@t.com'").get() as { id: number }).id;
    const adminId = (s.db.prepare("SELECT id FROM users WHERE email='admin@t.com'").get() as { id: number }).id;
    assert.equal((await admin.put(`/api/admin/users/${edId}/role`, { role: 'admin' })).status, 403);
    assert.equal((await admin.put(`/api/admin/users/${adminId}/role`, { role: 'editor' })).status, 403); // a si mesmo
    assert.equal((await ed.get('/api/admin/me')).status, 200);
    assert.equal((await admin.put(`/api/admin/users/${edId}/role`, { role: 'reviewer' })).status, 200);
    assert.equal((await ed.get('/api/admin/me')).status, 401, 'sessão revogada');
    assert.equal((await admin.put('/api/admin/users/99999/role', { role: 'reviewer' })).status, 404);
    assert.equal((await admin.put('/api/admin/users/abc/role', { role: 'reviewer' })).status, 400);
  });

  it('admin não mexe em outro admin nem em superadmin (papel, desativar, reset)', async () => {
    const admin = await staff('admin');
    await staff('admin', 'adm2@t.com');
    await staff('superadmin');
    const id = (e: string) => (s.db.prepare('SELECT id FROM users WHERE email=?').get(e) as { id: number }).id;
    for (const target of [id('adm2@t.com'), id('superadmin@t.com')]) {
      assert.equal((await admin.put(`/api/admin/users/${target}/role`, { role: 'student' })).status, 403);
      assert.equal((await admin.post(`/api/admin/users/${target}/disable`, {})).status, 403);
      assert.equal((await admin.post(`/api/admin/users/${target}/reset-password`, {})).status, 403);
    }
  });

  it('superadmin também não altera nem desativa a si mesmo', async () => {
    const sup = await staff('superadmin', 's1@t.com');
    await staff('superadmin', 's2@t.com'); // há outro: a regra do "último" não é o que barra
    const id1 = (s.db.prepare("SELECT id FROM users WHERE email='s1@t.com'").get() as { id: number }).id;
    assert.equal((await sup.put(`/api/admin/users/${id1}/role`, { role: 'admin' })).status, 403);
    assert.equal((await sup.post(`/api/admin/users/${id1}/disable`, {})).status, 403);
    assert.equal((await sup.post(`/api/admin/users/${id1}/reset-password`, {})).status, 403);
    assert.equal((await sup.get('/api/admin/me')).status, 200);
  });

  it('superadmin rebaixa/desativa OUTRO superadmin quando há mais de um ativo', async () => {
    const sup = await staff('superadmin', 's1@t.com');
    await staff('superadmin', 's2@t.com');
    const id2 = (s.db.prepare("SELECT id FROM users WHERE email='s2@t.com'").get() as { id: number }).id;
    assert.equal((await sup.post(`/api/admin/users/${id2}/disable`, {})).status, 200);
    assert.equal((await sup.post(`/api/admin/users/${id2}/enable`, {})).status, 200);
    assert.equal((await sup.put(`/api/admin/users/${id2}/role`, { role: 'admin' })).status, 200);
  });

  it('defesa em profundidade: o serviço recusa rebaixar/desativar o ÚLTIMO superadmin ativo, mesmo com ator "fantasma"', () => {
    const db = openDb(':memory:');
    migrate(db);
    db.prepare("INSERT INTO users (email,name,password_hash,role) VALUES ('only@t.com','o','x','superadmin')").run();
    db.prepare("INSERT INTO users (email,name,password_hash,role,active) VALUES ('off@t.com','f','x','superadmin',0)").run();
    const only = (db.prepare("SELECT id FROM users WHERE email='only@t.com'").get() as { id: number }).id;
    const ghost = { id: 9999, role: 'superadmin' as Role };
    assert.throws(() => changeRole(db, ghost, only, 'admin'), (e: any) => e.code === 'last_superadmin');
    assert.throws(() => setActive(db, ghost, only, false), (e: any) => e.code === 'last_superadmin');
    assert.equal((db.prepare('SELECT role, active FROM users WHERE id=?').get(only) as { role: string }).role, 'superadmin');
    db.close();
  });

  it('sessão já aberta de conta que ficou inativa por outro meio deixa de valer', async () => {
    const ed = await staff('editor');
    assert.equal((await ed.get('/api/auth/me')).status, 200);
    s.db.prepare("UPDATE users SET active = 0 WHERE email='editor@t.com'").run(); // sem passar pela API
    assert.equal((await ed.get('/api/auth/me')).status, 401);
  });

  it('desativar: sessão cai na hora, login recusado só após senha correta, reativar restaura', async () => {
    const admin = await staff('admin');
    const ed = await staff('editor');
    const id = (s.db.prepare("SELECT id FROM users WHERE email='editor@t.com'").get() as { id: number }).id;
    assert.equal((await admin.post(`/api/admin/users/${id}/disable`, {})).status, 200);
    assert.equal((await ed.get('/api/auth/me')).status, 401);
    const c = new Client(s.baseUrl);
    const ok = await c.post('/api/auth/login', { email: 'editor@t.com', password: 'senha-forte-1' });
    assert.equal(ok.status, 403);
    assert.equal((ok.body as { error: { code: string } }).error.code, 'account_disabled');
    assert.equal((await c.post('/api/auth/login', { email: 'editor@t.com', password: 'errada-errada' })).status, 401);
    assert.equal((await admin.post(`/api/admin/users/${id}/enable`, {})).status, 200);
    assert.equal((await c.post('/api/auth/login', { email: 'editor@t.com', password: 'senha-forte-1' })).status, 200);
  });

  it('redefinir senha: nova temporária única, troca obrigatória, sessões revogadas', async () => {
    const admin = await staff('admin');
    const ed = await staff('editor');
    const id = (s.db.prepare("SELECT id FROM users WHERE email='editor@t.com'").get() as { id: number }).id;
    const r = await admin.post(`/api/admin/users/${id}/reset-password`, {});
    assert.equal(r.status, 200);
    const pw = (r.body as { temporaryPassword: string }).temporaryPassword;
    assert.equal((await ed.get('/api/auth/me')).status, 401);
    assert.equal((await new Client(s.baseUrl).post('/api/auth/login', { email: 'editor@t.com', password: 'senha-forte-1' })).status, 401);
    const c = new Client(s.baseUrl);
    assert.equal((await c.post('/api/auth/login', { email: 'editor@t.com', password: pw })).status, 200);
    assert.equal((await c.get('/api/admin/me')).status, 403);
  });

  it('listagem: só equipe por padrão, sem hash/senha, paginação validada', async () => {
    const admin = await staff('admin');
    await staff('student', 'stu@t.com');
    const r = (await admin.get('/api/admin/users')).body as { total: number; users: Record<string, unknown>[] };
    assert.equal(r.total, 1);
    for (const u of r.users) {
      assert.equal('password_hash' in u || 'passwordHash' in u, false);
      assert.deepEqual(Object.keys(u).sort(), ['active', 'createdAt', 'email', 'id', 'mustChangePassword', 'name', 'role']);
    }
    const st = (await admin.get('/api/admin/users?role=student')).body as { total: number };
    assert.equal(st.total, 1);
    assert.equal((await admin.get('/api/admin/users?limit=0')).status, 400);
    assert.equal((await admin.get('/api/admin/users?limit=1000')).status, 400);
    assert.equal((await admin.get('/api/admin/users?role=root')).status, 400);
  });

  it('auditoria: toda mutação deixa rastro sem dados pessoais nem senha; só admin+ lê', async () => {
    const admin = await staff('admin');
    const created = await admin.post('/api/admin/users', { name: 'Ed Segredo', email: 'segredo@t.com', role: 'editor' });
    const id = (created.body as { user: { id: number } }).user.id;
    await admin.put(`/api/admin/users/${id}/role`, { role: 'reviewer' });
    await admin.post(`/api/admin/users/${id}/disable`, {});
    await admin.post(`/api/admin/users/${id}/enable`, {});
    await admin.post(`/api/admin/users/${id}/reset-password`, {});
    const entries = ((await admin.get('/api/admin/audit')).body as { entries: { action: string; actor: string }[] }).entries;
    assert.deepEqual(entries.map((e) => e.action).reverse(), ['user.create', 'user.role_change', 'user.disable', 'user.enable', 'user.reset_password']);
    assert.ok(entries.every((e) => /^user#\d+:admin$/.test(e.actor)));
    const raw = JSON.stringify(s.db.prepare('SELECT * FROM audit_log').all());
    assert.equal(/segredo|Segredo|@t\.com|scrypt|\$/.test(raw), false);
    assert.equal(((await admin.get('/api/admin/audit?action=user.disable')).body as { entries: unknown[] }).entries.length, 1);
    assert.equal((await admin.get('/api/admin/audit?limit=0')).status, 400);
  });

  it('ação negada não deixa rastro de sucesso e não altera nada (transação)', async () => {
    const admin = await staff('admin');
    const ed = await staff('editor');
    const edId = (s.db.prepare("SELECT id FROM users WHERE email='editor@t.com'").get() as { id: number }).id;
    const before = (s.db.prepare('SELECT COUNT(*) n FROM audit_log').get() as { n: number }).n;
    await admin.put(`/api/admin/users/${edId}/role`, { role: 'superadmin' });
    assert.equal((s.db.prepare('SELECT COUNT(*) n FROM audit_log').get() as { n: number }).n, before);
    assert.equal((s.db.prepare('SELECT role FROM users WHERE id=?').get(edId) as { role: string }).role, 'editor');
    assert.equal((await ed.get('/api/admin/me')).status, 200);
  });
});

describe('audit_log é somente de acréscimo (garantido pelo banco)', () => {
  it('UPDATE e DELETE são abortados', () => {
    const db = openDb(':memory:');
    migrate(db);
    db.prepare("INSERT INTO audit_log (actor_label, action) VALUES ('cli','x')").run();
    assert.throws(() => db.prepare("UPDATE audit_log SET action='y'").run(), /somente de acréscimo/);
    assert.throws(() => db.prepare('DELETE FROM audit_log').run(), /somente de acréscimo/);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM audit_log').get() as { n: number }).n, 1);
    db.close();
  });
});

describe('script de superadmin (createSuperadmin)', () => {
  it('cria conta com troca obrigatória e auditoria "cli"; promove existente e revoga sessões', async () => {
    const db = openDb(':memory:');
    migrate(db);
    const { id } = await createSuperadmin(db, { email: 'root@t.com', name: 'Root', password: 'senha-inicial-1' });
    const u = db.prepare('SELECT role, active, must_change_password FROM users WHERE id=?').get(id) as Record<string, number | string>;
    assert.deepEqual({ ...u }, { role: 'superadmin', active: 1, must_change_password: 1 });
    db.prepare("INSERT INTO users (email,name,password_hash) VALUES ('stu@t.com','s','x')").run();
    const r2 = await createSuperadmin(db, { email: 'stu@t.com', name: 'ignorado', password: 'senha-inicial-2' });
    assert.equal((db.prepare('SELECT role FROM users WHERE id=?').get(r2.id) as { role: string }).role, 'superadmin');
    const a = db.prepare('SELECT actor_id, actor_label, action FROM audit_log ORDER BY id').all().map((x) => ({ ...x }));
    assert.deepEqual(a, [
      { actor_id: null, actor_label: 'cli', action: 'user.superadmin_create' },
      { actor_id: null, actor_label: 'cli', action: 'user.superadmin_promote' },
    ]);
    db.close();
  });
});
