# Dificuldade das questões: auditoria (Issue #20)

Conferido no código em 31/12/2026. **A dificuldade é um rótulo declarado pelo autor. Não existe adaptação automática de nível.** Nada reclassifica, calibra ou escolhe questões pela dificuldade.

## Valores e conversão
| Lugar | Valores | Padrão | Evidência |
|---|---|---|---|
| Banco (`questions`, `answers`, `answer_events`) | `facil`, `medio`, `dificil` (CHECK) | sem padrão (NOT NULL) | `db/migrations.ts`, `migrations-structure.ts` |
| CMS (API/editor) | os mesmos | nenhum na API; o editor abre em `medio` | `cms/validate.ts`, `QuestionEditor.tsx` |
| CSV/XLSX | `facil/medio/dificil` (aceita acento e maiúscula: `strip`) | coluna obrigatória | `cms/import.ts` |
| Pacote `.studium` | `basic`, `intermediate`, `advanced` | `intermediate` se omitido | `packages/schema.ts`, `convert.ts` (`LEVEL`) |
| Rascunho de IA | os do banco, escolhidos por quem pede | — | `ai/routes.ts`, `ai/generate.ts` |
| Motor de materiais | fixo `medio` | — | `engine/publisher.ts` |
| Conteúdo legado/seed | `facil/medio/dificil` | — | `content/seed.ts`, `content/enem.ts` |

## Matriz de fluxo
| Fluxo | Usa a dificuldade? | Efeito real |
|---|---|---|
| CMS → revisão → publicação | grava | copia para `questions.difficulty` (`cms/revisions.ts`) |
| Pacote → prévia → rascunho | converte | `LEVEL`; mudança aparece no diff (`packages/plan.ts`) |
| Aula/trilha do aluno | só exibe | selo "Nível …" no `Quiz.tsx`; ordem é `lesson_questions.position`, não o nível |
| Atividade / simulado | não | questões e ordem são fixas (`exam_questions`, `position`) |
| Registro da resposta | copia | instantâneo em `answers.difficulty`; editar a questão não muda o histórico |
| Revisão espaçada | **sim, só no intervalo** | divisor 0,85/1/1,25 no ganho de estabilidade (`review/schedule.ts`, `pedagogy/config.ts`); a escolha do que revisar usa data de vencimento, não nível |
| Domínio do tópico | **sim, uma regra** | `consolidado` exige ao menos 1 acerto médio/difícil quando o banco do tópico tem algo além de fácil (`pedagogy/mastery.ts`); também mostra acertos por nível |
| Relatórios do CMS | conta/mostra | questões publicadas por nível; nível em "uso das questões" |
| Exportação da conta/CSV | exporta | campo `dificuldade`/`difficulty` |

## Progressão por dificuldade
Não existe. Não há sequência fácil→difícil, desbloqueio por nível, nem escolha de próxima questão pelo desempenho. É só rótulo, exibição, dois efeitos de domínio/revisão e contagens. `docs/pedagogia.md` já diz que o nível "não é calibrado".

## Lacunas (sem correção neste PR; mexem em regra ou formato)
1. O formato de pacote tem nomes diferentes do banco (`basic/...` × `facil/...`); a conversão é correta, mas o esquema do CMS não aceita os nomes do pacote.
2. A API do CMS não tem padrão e o pacote tem (`intermediate`): omitir o campo é aceito num e recusado no outro.
3. O motor de materiais publica tudo como `medio` fixo, sem o autor declarar.
4. O divisor da revisão e a regra do domínio são heurísticas sem calibração (já documentado).
5. Telas do aluno só exibem o nível no quiz; nada de filtro ou progressão. Se o produto quiser progressão, é decisão do dono.

## Testes
`tests/difficulty-flow.test.ts` (novo): mapeamento pacote→banco, padrão `medio`, recusa de valores fora da lista no pacote e no CMS. Já existiam: `srs.test.ts` (efeito na revisão), `mastery.test.ts` (regra médio/difícil), `io.test.ts` (CSV).
