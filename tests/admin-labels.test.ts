import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';
import { ACTION_LABEL, TARGET_LABEL } from '../src/web/admin/labels';

it('toda ação e todo alvo gravados na auditoria têm nome em português no painel', () => {
  const files = fs.readdirSync('src/server', { recursive: true }).map(String).filter((f) => f.endsWith('.ts')); const actions = new Set<string>(); const targets = new Set<string>();
  for (const f of files) {
    const src = fs.readFileSync(path.join('src/server', f), 'utf8');
    for (const m of src.matchAll(/\baction:([^,\n]*)/g)) for (const x of m[1]!.matchAll(/'([a-z_]+\.[a-z_]+)'/g)) actions.add(x[1]!);
    for (const m of src.matchAll(/targetType: '([a-z_]+)'/g)) targets.add(m[1]!);
  }
  assert.ok(actions.size >= 25, `achou ${actions.size} ações`);
  assert.deepEqual([...actions].filter((a) => !ACTION_LABEL[a]), []); assert.deepEqual([...targets, 'cms_question', 'cms_lesson', 'cms_exam', 'question', 'lesson', 'exam'].filter((t) => !TARGET_LABEL[t]), []);
});
