# Recomendações: pré-requisitos, próxima atividade e explicabilidade

Auditoria da Issue #24 (31/12/2026). Só leitura do código e testes de regressão (`tests/recommendation-flow.test.ts`). Nenhum algoritmo, limiar, banco, formato `.studium`, XP ou segurança foi alterado.

## 1. Resposta curta

- **Não existe recomendação adaptativa.** O que o app chama de "próxima lição" é uma **ordem fixa** da trilha, filtrada pelo que o aluno concluiu (`pickNext`, `learning/trail.ts`).
- **Pré-requisitos são regra da trilha**, não relação pedagógica entre tópicos (`node_relations` começa vazia, ver `docs/migracao-0022-0023.md`).
- **Revisão pendente e domínio não entram na sugestão.** Eles aparecem em outros pontos (contador de revisões, estrela "apagando"), mas não mudam qual lição é sugerida.
- **O aluno não recebe o motivo** da sugestão. Vê título, matéria e tópico; o "porquê" (regra aplicada) não existe nos dados.

## 2. Mapa do fluxo atual

| Etapa | Onde | O que faz | Evidência |
|---|---|---|---|
| Estrutura | `path_stages`, `path_stage_requirements`, `path_items` | Estrela = tópico na trilha; vários pré-requisitos, de qualquer matéria; lição obrigatória ou opcional | `architecture.md` §157, `curriculum/paths.ts` |
| Validação ao salvar a trilha | `validatePlan` | Recusa círculo, auto-referência, pré-requisito fora da trilha, lição repetida | `tests/recommendation-flow.test.ts` (nova), `tests/curriculum-tree.test.ts` |
| Catálogo do aluno | `content/catalog.ts` `getCatalog` | Só tópico publicado com lição jogável (≥ 1 questão publicada). Tópico oculto é "atravessado": quem dependia dele passa a depender dos pré-requisitos dele, em cadeia. Se nenhuma lição obrigatória sobra, todas viram obrigatórias | `tests/content.test.ts`, `architecture.md` §141 |
| Estado da trilha | `learning/trail.ts` `computeTrail` (função pura) | Tópico liberado = todos os pré-requisitos **concluídos** (todas as obrigatórias aprovadas, ≥ 70%) ou já iniciado. Lição disponível = tópico liberado e obrigatória anterior concluída | `tests/trail.test.ts`, nova |
| Próxima lição | `pickNext` | 1º tópico `in_progress` com lição obrigatória disponível; senão o 1º liberado, na ordem das matérias e tópicos. `null` se nada resta | `tests/trail.test.ts`, nova |
| Entrega ao aluno | `/api/trail`, `/api/today` (`review/routes.ts`), fim de tentativa | Mesmo `pickNext`, em três lugares | `learning/progress.ts`, `review/routes.ts`, `learning/attempts.ts` |
| Telas | `Today.tsx`, `Trail.tsx` | Cartão "Continuar trilha / Retomar lição"; tópico trancado mostra "Conclua “X” para liberar este tópico" | `e2e-student-trail.test.ts` |
| Revisão pendente | `review/service.ts`, `routes.ts` (`fading`) | Conta revisões vencidas e marca a estrela "apagando". **Não** altera `pickNext` | código |

## 3. Implementado × só documentado

| Item | Situação |
|---|---|
| Ordem de trilha + pré-requisitos múltiplos entre matérias | Implementado e testado |
| Bloqueio de círculo e referência quebrada ao salvar/aplicar trilha | Implementado e testado |
| Religação de pré-requisito quando o tópico some do catálogo | Implementado |
| Retomada de tentativa aberta | Implementado |
| Explicação do bloqueio ("conclua X") | Implementado (só o que falta, só no tópico trancado) |
| Recomendação baseada em domínio, lacuna ou revisão | **Só documentado** (`docs/VISAO_E_ROADMAP.md` §7 e etapas 6.4 a 6.7 em `pedagogia.md`; 6.4 "pausada") |
| Explicação da recomendação ("por que esta lição?") | **Só documentado** (princípio 7 do roadmap); inexistente nos dados |
| Relações pedagógicas entre tópicos (`node_relations`) | Tabela existe, vazia; não é lida pela trilha |

## 4. Casos limite (comportamento observado, travado por teste)

1. **Círculo no catálogo** (A exige B, B exige A): os dois ficam `locked` e `pickNext` devolve `null`. O app mostra "Conclua “B” para liberar" sem saída. Isso não chega ao banco: `validatePlan` recusa ao salvar e o gatilho `path_requirement_no_cycle` (migração de estrutura) aborta com `path_cycle` na inserção. O caso só existe com dado montado à mão, como no teste.
2. **Pré-requisito que não existe no catálogo** (id sem tópico) tranca o tópico para sempre em `computeTrail`. No fluxo real isso é evitado: a chave estrangeira impede id inexistente e `getCatalog` religa pré-requisito de tópico oculto ou sem lição jogável. O caso só existe com dado montado à mão.
3. **Já iniciado nunca tranca**: pré-requisito novo não derruba quem já tem lição concluída.
4. **Pré-requisito é "concluído", não "dominado"**: concluir todas as lições obrigatórias com ≥ 70% libera; a estimativa de domínio (`pedagogy/`) não participa.
5. **Tópico sem lição obrigatória no dado cru** não gera sugestão (o catálogo evita isso promovendo as opcionais).
6. O teste existente "pré-requisito vale só dentro da disciplina" (`trail.test.ts`) tem nome enganoso: ele só mostra que progresso em Y não libera X **sem** vínculo; com vínculo, a regra vale entre matérias (agora coberto em `recommendation-flow.test.ts`).

## 5. Explicabilidade: o que o aluno consegue entender

| Pergunta do aluno | Dado disponível | Responde? |
|---|---|---|
| Qual é a próxima lição? | `NextLesson` (título, tópico, matéria, progresso, retomar) | Sim |
| Por que **esta** e não outra? | Nada (sem campo de motivo; ordem fixa) | **Não** |
| Por que este tópico está trancado? | `prerequisites` + status dos tópicos | Sim, só os que faltam |
| Por que a estrela está apagando? | `fading` (revisão vencida) | Sim, com texto na tela |
| A sugestão considerou meus erros? | Não considera | Não, e a tela não diz isso |

## 6. Lacunas e propostas priorizadas

Nenhuma delas foi implementada; as que criam regra nova dependem de decisão do dono.

| # | Proposta | Tipo | Precisa de decisão? |
|---|---|---|---|
| 1 | **Rótulo honesto na tela**: dizer "próxima da trilha" em vez de sugerir adaptação, e mostrar o motivo fixo ("continua o tópico X" ou "primeiro tópico liberado") derivado de dados que o servidor já tem | Explicabilidade, sem algoritmo novo | Texto/produto: sim (pequena) |
| 2 | Fazer `computeTrail` ignorar pré-requisito fora do catálogo em vez de trancar para sempre (defesa em profundidade; hoje inalcançável pelo fluxo real) | Regra | Sim: ignorar ou bloquear é política |
| 3 | Teste ponta a ponta de tópico oculto com pré-requisito em cadeia pela API (hoje só lido no código de `getCatalog`) | Teste | Não |
| 4 | **Usar revisão vencida na sugestão** (ex.: sugerir revisar antes de avançar) | Recomendação nova | Sim: política pedagógica |
| 5 | **Pré-requisito por domínio** em vez de por conclusão | Limiar pedagógico | Sim |
| 6 | Preencher `node_relations` com confirmação humana e ler na trilha | Modelo novo | Sim |
| 7 | Mensagem de saída quando o tópico trancado não tem pré-requisito liberável (círculo ou id quebrado) | Tela | Pequena |

## 7. Não verificado

- Telas **não** conferidas no navegador nem em largura de celular nesta Issue: nenhuma tela foi alterada.
- Não há dado real de aluno envolvido; tudo foi feito com fixtures.
