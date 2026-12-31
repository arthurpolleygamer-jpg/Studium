# Revisão espaçada: auditoria (Issue #23)

Conferido no código em 31/12/2026. Nenhum código de produção, banco, parâmetro ou formato foi alterado. Os números abaixo vêm de `pedagogy/config.ts` (`SRS`), `review/schedule.ts`, `review/agenda.ts` e `review/service.ts`.

## Fórmulas e regras atuais
| Item | Regra | Onde |
|---|---|---|
| Retenção estimada | `R(t) = 0,9^(t/S)`; `t` = dias desde a última revisão; `t<0` conta como 0 | `schedule.ts` |
| Estabilidade inicial (1º contato) | erro 1; acerto chute 1; dúvida 2; certeza 3 (sem confiança = certeza) | `config.ts` |
| Erro | `S × 0,3`, piso 1; `lapses + 1`; o atraso não importa | `nextState` |
| Acerto | `S × (1 + rel·conf / dif)`; `rel = clamp((1−R)/0,1; 0,1; 2)`; `conf` 1/0,75/0,5; `dif` = fácil 0,85, médio 1, difícil 1,25 × `(1 + 0,1·min(lapses,5))` | `nextState` |
| Intervalo | `round(S × m)`, mínimo 1, máximo 365 dias; `m` = multiplicador do aluno (0,5 a 2) | `intervalFor` |
| Multiplicador do aluno | só ativo com 20+ observações; máxima verossimilhança com encolhimento para 1 | `estimateMultiplier` |
| Vencimento | `due_date <= hoje` no fuso do aluno | `review/service.ts` |
| Fila | até 20 itens, ordem `due_date, stability, id`; só questão/aula/tópico publicados do objetivo ativo; discursiva fora | `getQueue` |
| Idempotência | só o 1º contato do dia com cada questão altera a agenda (`last_reviewed_on >= hoje` não muda nada); a revisão ainda repete o feedback gravado | `scheduleAfterAnswer`, `answerReview` |

**Trajetória de quem acerta sempre, no dia, com certeza** (intervalos em dias, fixada em `tests/review-audit.test.ts`): fácil 3, 7, 15, 32, 70, 152, 331, 365; médio 3, 6, 12, 24, 48, 96, 192, 365; difícil 3, 5, 9, 17, 30, 54, 97, 175.

## Matriz dos fluxos
| Fluxo | Cria/atualiza agenda? | Entra como observação do multiplicador? | Observações |
|---|---|---|---|
| Lição (`answerQuestion`) | sim, via `applyAnswer` | sim, a partir do 2º contato em dia diferente; acerto "chute" não entra | pode adiantar o item antes do vencimento: o ganho é pequeno (R alto) |
| Revisão (`answerReview`) | sim, via `applyAnswer` | idem | exige vencida (409 `not_due`); uma tentativa `review` por dia; 5 XP por acerto |
| Simulado (`exams close`) | sim, ao encerrar, no dia do prazo se atrasou | sim, **sem** o filtro de "chute" (confiança é sempre `null`) | em branco não agenda; anulada (despublicada) não agenda; acerto sem confiança vale "certeza" |
| Atividade (formatos interativos) | igual à lição | igual | não há fluxo separado: passa por `applyAnswer` |
| Discursiva | não (sem correção automática) | não | fora da fila e da contagem |
| Prática repetida no mesmo dia | não altera | não | protege contra memória de curto prazo |

## Casos extremos verificados (testes novos)
- Intervalo nunca sai de [1, 365] e é inteiro; multiplicador escala o intervalo.
- Resposta muito atrasada: ganho limitado a `1 + relGainMax` (×3 antes da dificuldade); a observação guarda o atraso real.
- Resposta em R = 100%: ganho mínimo positivo; acerto nunca reduz, erro nunca aumenta.
- Penalidade por recaídas para em 5.
- Relógio/fuso para trás: não reagenda nem grava observação inválida (o `CHECK elapsed_days >= 1` do banco não é violado).
- Questão despublicada: sai da fila, a agenda fica intacta, volta vencida ao republicar; respostas antigas permanecem.
- O "dia" segue o fuso do aluno: mesmo instante UTC, vencimento diferente.

## Histórico e edição de conteúdo
A agenda é por `(aluno, questão)`. Editar a questão (nova versão publicada) **não zera nem recalcula** a agenda: a estabilidade vale para o ID, não para o texto. As respostas gravadas guardam a versão e a dificuldade da época (`answers.question_version`, `answers.difficulty`), então o histórico não muda. Se a edição mudar o sentido ou o gabarito, a agenda continua como estava (ver proposta 3).

## O que as métricas conseguem sustentar
- **Retenção estimada** (`estimatedRetention` no domínio) é a média de `0,9^(dias/S)` dos itens: é a **previsão do modelo**, não retenção medida. Os parâmetros são heurísticas sem calibração com alunos reais (`docs/pedagogia.md`).
- O único dado empírico é `srs_observations` (previsto × acontecido), usado só para o multiplicador. Ele **não** é exibido como taxa de retenção real.
- Os testes com "alunos sintéticos" validam o algoritmo contra uma simulação, não contra pessoas.
- "Retenção D1/D7/D30" do painel (`analytics`) é **retorno de uso** (voltou a responder), outra coisa. Os nomes se confundem.
- Não é sustentável afirmar "X% de retenção" ou "memorização garantida".

## Falhas e limitações encontradas (sem alterar regra)
1. A estabilidade não tem teto; só o intervalo para em 365. Depois disso, acertos continuam inflando `S` sem efeito visível.
2. No simulado, acerto sem confiança vale "certeza" (estabilidade inicial 3) e entra como observação mesmo se foi chute.
3. `progress.md` (Etapa 5) ainda descreve caixas de Leitner; o código atual usa o modelo de estabilidade (migração de modelo posterior). Texto histórico, mantido.
4. O multiplicador vem de todos os itens do aluno misturados; não distingue disciplina nem formato.
5. Item vencido há muito tempo e respondido certo ganha o máximo (×3 antes da dificuldade): acerto atrasado pode ser sorte e conta como forte evidência.
6. A fila ordena por data e estabilidade, não por retenção atual; itens muito atrasados e recentes se misturam.
7. O limite de 20 itens por sessão deixa o restante vencido; nada reduz a carga acumulada depois de ausência longa.

## Propostas (não implementadas; dependem de decisão de produto)
1. Teto de estabilidade coerente com os 365 dias (ex.: `S ≤ 365/m`).
2. No simulado, tratar confiança ausente como "dúvida" ou não gerar observação.
3. Ao publicar nova versão com gabarito ou enunciado materialmente diferente, oferecer ao editor "reiniciar agenda" explícito (hoje não existe; não apagar nada automaticamente).
4. Ordenar a fila por retenção estimada crescente.
5. Política de retorno após ausência longa (limitar carga diária ou reagendar em lote), com validação em dados reais.
6. Mostrar ao aluno "previsão do modelo" no lugar de "retenção", e coletar dado real antes de qualquer afirmação.

## Testes
`tests/review-audit.test.ts` (13 testes novos). Já existiam: `srs.test.ts` (modelo e alunos sintéticos), `review.test.ts` (fluxos e idempotência), `migration-srs.test.ts`.
