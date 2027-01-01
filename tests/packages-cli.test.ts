/** Fluxo real da CLI de pacotes (scripts/package.ts): build -> check do exemplo versionado e erros estruturais acionáveis. Sem banco, sem rede. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { checkPackage } from '../src/server/modules/packages/check';
import { openPackage } from '../src/server/modules/packages/reader';

const ROOT = path.join(import.meta.dirname, '..');
const EXEMPLO = path.join(ROOT, 'docs/pacote/exemplo');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studium-cli-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const cli = (...args: string[]) => { const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/package.ts', ...args], { cwd: ROOT, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
let n = 0; const copy = () => { const d = path.join(tmp, `p${n++}`); fs.cpSync(EXEMPLO, d, { recursive: true }); return d; };
const build = (dir: string) => { const f = `${dir}.studium`; const r = cli('build', dir, f); assert.equal(r.code, 0, r.out); return f; };

describe('CLI de pacotes: construir e conferir o exemplo', () => {
  it('build gera o arquivo, check o aceita (exit 0) e a construção é determinística', () => {
    const a = path.join(tmp, 'a.studium'); const b = path.join(tmp, 'b.studium');
    const r = cli('build', EXEMPLO, a); assert.equal(r.code, 0, r.out); assert.match(r.out, /Criado .*a\.studium/);
    assert.equal(cli('build', EXEMPLO, b).code, 0); assert.ok(fs.readFileSync(a).equals(fs.readFileSync(b)), 'mesma pasta, mesmo arquivo');
    const c = cli('check', a); assert.equal(c.code, 0, c.out); assert.match(c.out, /16 conteúdos, 0 com erro\. Pacote válido\./); assert.doesNotMatch(c.out, /^ERRO/m);
  });
  it('o pacote construído cobre aulas, questões (todos os tipos do exemplo), atividade, avaliação, trilha e mídia', async () => {
    const f = path.join(tmp, 'cobertura.studium'); const r = cli('build', EXEMPLO, f); assert.equal(r.code, 0, r.out);
    const c = checkPackage(await openPackage(new Uint8Array(fs.readFileSync(f))));
    assert.equal(c.ok, true); assert.ok(c.items.every((i) => i.valid));
    const por = (t: string) => c.items.filter((i) => i.type === t).length;
    assert.deepEqual([por('lesson'), por('question'), por('activity'), por('assessment'), por('learning_path')], [2, 11, 1, 1, 1]);
    const types = new Set(JSON.parse(fs.readFileSync(path.join(EXEMPLO, 'questions/questoes.json'), 'utf8')).map((q: { question_type: string }) => q.question_type));
    for (const t of ['single_choice', 'multiple_select', 'true_false', 'numeric', 'fill_blank', 'ordering', 'matching', 'essay']) assert.ok(types.has(t), t);
    const blocos = fs.readdirSync(path.join(EXEMPLO, 'lessons')).map((x) => fs.readFileSync(path.join(EXEMPLO, 'lessons', x), 'utf8')).join('');
    for (const t of ['image', 'audio', 'animation', 'activity_reference', 'question_reference']) assert.ok(blocos.includes(`"type": "${t}"`), t);
  });
});

describe('CLI de pacotes: erros estruturais acionáveis', () => {
  it('JSON quebrado: recusa com o arquivo apontado e sem despejar o conteúdo', () => {
    const d = copy(); const f = path.join(d, 'lessons/aula-001.json'); fs.writeFileSync(f, '{ "title": "SEGREDO-NAO-VAZAR", '); const r = cli('check', build(d));
    assert.equal(r.code, 1); assert.match(r.out, /ERRO .*aula-001\.json/); assert.doesNotMatch(r.out, /SEGREDO-NAO-VAZAR/);
  });
  it('manifest ausente: recusa com mensagem clara', () => {
    const d = copy(); fs.rmSync(path.join(d, 'manifest.json')); const r = cli('check', build(d)); assert.equal(r.code, 1); assert.match(r.out, /manifest/i);
  });
  it('arquivo alterado depois da lista de conferência: check recusa', async () => {
    const f = build(copy()); const JSZip = (await import('jszip')).default; const z = await JSZip.loadAsync(fs.readFileSync(f)); z.file('lessons/aula-001.json', `${await z.file('lessons/aula-001.json')!.async('string')} `);
    const adulterado = path.join(tmp, 'adulterado.studium'); fs.writeFileSync(adulterado, await z.generateAsync({ type: 'uint8array' }));
    const r = cli('check', adulterado); assert.equal(r.code, 1); assert.match(r.out, /aula-001\.json/);
  });
  it('questão inválida: o pacote abre, o item é marcado com erro e o código de saída é 1', () => {
    const d = copy(); const f = path.join(d, 'questions/questoes.json'); const qs = JSON.parse(fs.readFileSync(f, 'utf8')); delete qs[0].statement; fs.writeFileSync(f, JSON.stringify(qs));
    const r = cli('check', build(d)); assert.equal(r.code, 1); assert.match(r.out, /ERRO\s+questions\/questoes\.json/); assert.match(r.out, /[1-9]\d* com erro/);
  });
  it('arquivo que não é pacote, arquivo inexistente e pasta inexistente: mensagem curta, exit 1, sem rastro de pilha', () => {
    const lixo = path.join(tmp, 'lixo.studium'); fs.writeFileSync(lixo, 'isto não é um zip');
    for (const args of [['check', lixo], ['check', path.join(tmp, 'nao-existe.studium')], ['build', path.join(tmp, 'nao-existe'), path.join(tmp, 'o.studium')], ['build', lixo, path.join(tmp, 'o.studium')]]) { const r = cli(...args); assert.equal(r.code, 1, args.join(' ')); assert.match(r.out, /^ERRO/m); assert.doesNotMatch(r.out, /\n\s+at /); }
    assert.equal(fs.existsSync(path.join(tmp, 'o.studium')), false);
  });
  it('sem argumentos: mostra o uso e sai com 2', () => { const r = cli(); assert.equal(r.code, 2); assert.match(r.out, /^Uso:/); });
});
