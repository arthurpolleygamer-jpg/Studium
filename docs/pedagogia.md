# Motor pedagógico: critérios e parâmetros

Este documento é a fonte de verdade dos indicadores pedagógicos do STUDIUM. Cresce a cada etapa
da Fase 6. **Princípio:** nenhum indicador é apresentado como medida científica sem calibração.
Todo parâmetro tem valor, justificativa e status (`heurística` = escolha razoável, não calibrada
com dados reais; `calibrado` = ajustado com dados, com a data e a base).

## Registro de respostas (Etapa 6.1) ✅

Toda resposta (lição, revisão, simulado) fica em `answers`, uma vez só. `answer_events` é uma visão dela com o que vale como
evidência: já entregue e já corrigido. Em branco e discursiva sem correção não entram. Indicadores são **calculados** a partir dele; nunca guardados
como verdade.

| Campo | Origem | Confiabilidade |
|---|---|---|
| `is_correct`, `question_id`, `topic_id`, `answered_at`, `local_date` | servidor | verificado |
| `difficulty` | autoral (fácil/médio/difícil), copiada no momento da resposta | **não calibrada**: é opinião do autor, não medida |
| `prev_event_at` | servidor (último contato do aluno com a MESMA questão) | verificado |
| `confidence` (`chute`/`duvida`/`certeza`) | cliente, opcional | **autodeclarado**, não verificado |
| `elapsed_ms` (0 a 3 600 000) | cliente, opcional | **medido no cliente**, não verificado |

Regras: `confidence` e `elapsed_ms` são sinais fracos. **Nunca** concedem XP nem alteram a
correção. Reenviar uma resposta não duplica o evento nem troca os sinais originais.

Limitação do histórico anterior à migração 0005: o dia local foi aproximado pela data UTC.

## Modelo de domínio por tópico (Etapa 6.2) ✅

Código: `modules/pedagogy/mastery.ts` (função pura), parâmetros em `modules/pedagogy/config.ts`
(versão `v2-heuristica`, devolvida em `GET /api/mastery`).

**Não existe "nota de domínio" única.** Acerto bruto não é domínio: 4 de 4 numa tarde não é o
mesmo que 8 de 8 em dois dias. Cada tópico traz componentes separados e um estado decidido por
regras escritas; a lista `reasons` diz qual regra decidiu.

### Componentes
| Componente | Como é calculado | O que NÃO significa |
|---|---|---|
| Acerto observado | acertos ponderados ÷ respostas ponderadas | não é domínio |
| Acerto descontado o chute | `(acerto − piso) ÷ (1 − piso)`, mínimo 0. O piso é a média de `1 ÷ alternativas` das respostas contadas: 0,25 com 4, 0,20 com 5, 0,50 em verdadeiro ou falso e 0 quando não há o que chutar (lacuna, número, discursiva). Cada resposta guarda quantas alternativas havia (`option_count`), então editar a questão não muda o passado | não corrige outras causas de acerto sem saber |
| **Estimativa conservadora** | limite inferior de Wilson (95% unilateral) do acerto, depois descontado o chute | não é probabilidade de acertar a prova |
| Dificuldade | contagem de respostas e acertos por nível (fácil/médio/difícil), mostrada à parte | o nível é opinião do autor, não calibrado |
| Recorrência | questões com último resultado errado; questões erradas 2+ vezes | |
| Consistência | acerto por dia de estudo (últimos 3) e desempenho recente (últimas 6 respostas) | |
| Recência | dias desde o último contato; revisões vencidas hoje e atrasadas | ainda **não** decai o número: a retenção por item vem na 6.3 |

### Regras de repetição
Só o **primeiro contato do dia** com cada questão conta. Refazer a lição em sequência depois de ver
as respostas é memória de curto prazo, não recuperação; essas repetições são gravadas, aparecem em
`evidence.repeatsIgnored` e não entram no cálculo. A mesma questão em OUTRO dia conta normalmente.
Acerto declarado como "chute" vale meia evidência; erro sempre vale inteiro.

### Estados (avaliados nesta ordem)
1. **sem evidência**: menos de 4 questões *distintas* (repetir a mesma não conta). Não se mostra número.
2. **frágil**: acerto descontado o chute < 50%, **ou** 2+ questões erradas mais de uma vez.
3. **consolidado**: TODOS: ≥ 6 questões distintas; ≥ 2 dias; estimativa conservadora ≥ 45%; acerto ≥ 70% em
   cada um dos 2 últimos dias; nenhuma questão com o último resultado errado; e, se o tópico tem
   questões médias/difíceis, ao menos um acerto nelas.
4. **em desenvolvimento**: o resto; `reasons` lista cada critério de consolidação não atendido.

### Parâmetros (todos `heurística`, sem calibração com alunos reais)
| Parâmetro | Valor | Justificativa |
|---|---|---|
| `guessFloor` | 0,25 | usado só se a resposta não disser quantas alternativas havia |
| `z` | 1,645 | convenção estatística (95% unilateral) |
| `guessedCorrectWeight` | 0,5 | acerto chutado é evidência fraca; valor arbitrário, ajustável |
| `minDistinctQuestions` | 4 | ordem de uma lição; abaixo disso, qualquer número seria ruído |
| consolidado: questões / dias / conservadora / dia recente | 6 / 2 / 0,45 / 0,70 | 6 acertos em 2 dias dão ≈ 0,48; é o menor "domínio" que exigimos |
| frágil: acerto descontado / questões recorrentes | 0,50 / 2 | acerto bruto ≈ 62%; dois pontos cegos repetidos |

### Limitações conhecidas
- Cada tópico tem 8 questões: "consolidado" significa "evidência consistente nesse banco pequeno",
  não "dominou o assunto". `evidence.bankSize` mostra a cobertura.
- Sem calibração de dificuldade, sem tempo de resposta verificado, sem alunos reais.
- Wilson assume respostas independentes; a regra do primeiro contato do dia reduz, mas não elimina, a violação.
- A recência ainda não rebaixa o estado; entra com o modelo de retenção da 6.3.

## Repetição espaçada adaptativa (Etapa 6.3) ✅

Código: `modules/review/schedule.ts` (puro), parâmetros `SRS` em `pedagogy/config.ts`. Substitui as
caixas fixas de Leitner; as datas de revisão já agendadas não mudaram na migração `0006`.

**Modelo.** Cada item tem uma *estabilidade* S: dias até a chance de lembrar cair a 90% (a meta).
Retenção estimada `R(t) = 0,9^(t/S)`. Intervalo = `S × multiplicador do aluno` (com meta 90% e
multiplicador 1, intervalo = S), entre 1 e 365 dias.
- **Primeiro contato:** S inicial 3 dias (acerto seguro), 2 (dúvida), 1 (chute ou erro).
- **Acerto:** `S' = S × (1 + ganho)`, `ganho = base × rel × confiança ÷ (dificuldade × (1 + 0,1 × erros))`,
  com `rel = (1 − R) ÷ 0,1` limitado a [0,1; 2]. Lembrar com mais esquecimento fortalece mais
  (efeito de espaçamento); revisar na hora exata dobra S; revisar cedo demais fortalece pouco.
- **Erro:** `S' = max(1, 0,3 × S)`.
- **Só o primeiro contato do dia com cada questão atualiza a agenda** (mesma regra do domínio).

**Personalização.** `estimateMultiplier` estima m tal que a retenção real do aluno é `0,9^(t/(m·S))`,
por máxima verossimilhança sobre as observações do próprio aluno (`srs_observations`), com
acerto = chute + (1 − chute) × R (chute = 1 ÷ alternativas da época) e uma penalidade `10 × (ln m)²` que encolhe m para 1 com pouca evidência.
Só liga com ≥ 20 observações; fica entre 0,5 e 2. Acerto declarado como "chute" não é observação.
O aluno vê o multiplicador, o número de observações e se está ativo em `GET /api/review`.

**Retenção no domínio.** A retenção estimada média dos itens do tópico aparece em
`recency.estimatedRetention`; abaixo de 70%, o tópico deixa de ser "consolidado".

### Parâmetros (todos `heurística`)
| Parâmetro | Valor | Justificativa |
|---|---|---|
| meta de retenção | 0,90 | convenção comum; é configurável |
| S inicial (seguro / dúvida / chute-erro) | 3 / 2 / 1 dias | herdado da escada anterior (1, 3, ...) |
| fator no erro / piso | 0,3 / 1 dia | erro derruba a memória, mas não a zera |
| ganho base, limites de `rel` | 1, [0,1; 2] | acerto pontual dobra; teto evita explosão |
| confiança (certeza / dúvida / chute) | 1 / 0,75 / 0,5 | acerto duvidoso é evidência mais fraca |
| dificuldade (fácil / médio / difícil) | 0,85 / 1 / 1,25 | autoral, não calibrada |
| penalidade por erro acumulado | +10% por erro, até 5 | item que já falhou cresce mais devagar |
| calibração: mínimo / encolhimento / faixa | 20 / 10 / 0,5 a 2 | evita personalizar com ruído |

### Validação e limites
Testada contra **alunos sintéticos** (esquecem 0,6× ou 1,8× o que o modelo supõe; 4 sementes):
personalizar aproxima a retenção da meta nos dois casos e, para quem retém bem, reduz as revisões.
**Isto valida o algoritmo contra alunos simulados, não contra pessoas.**
- A estimativa **subestima quem retém muito bem** (verdade 1,8, estimado ≈ 1,2; verdade 2,5, ≈ 1,35):
  quando quase tudo é acerto, os dados dizem pouco sobre o tamanho da memória. O erro vai para o lado
  seguro (revisões a mais, nunca a menos). Não ajustei parâmetros para esconder isso.
- "Erros acumulados" inclui o erro do primeiro contato (sinal de dificuldade do item para o aluno).
- A suposição de memória exponencial é uma simplificação; só dados reais dirão se vale trocar.
- O campo `box` da API foi substituído por `stabilityDays`/`intervalDays` (ainda não há cliente).

## Próximas seções (a preencher nas etapas seguintes)
6.2 modelo de domínio · 6.3 repetição espaçada adaptativa · 6.4 pré-requisitos e lacunas ·
6.5 plano de recuperação · 6.6 relatório · 6.7 retrospecto de calibração.
