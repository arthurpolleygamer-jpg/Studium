# Domínio por tópico: auditoria de evidências (Issue #22)

Conferido no código em 31/12/2026. Fonte: `pedagogy/mastery.ts` (função pura), `pedagogy/service.ts`, `pedagogy/config.ts`, `GET /api/mastery`, telas `Stats.tsx` e `Subject.tsx`. Domínio é calculado na hora; nada é gravado.

## Estados reais do modelo
| Estado | Quando | Número mostrado |
|---|---|---|
| `sem_evidencia` | menos de `minDistinctQuestions` (4) questões distintas | nenhum (`estimate = null`) |
| `fragil` | acerto descontado o chute < 0,5, ou 2+ questões erradas mais de uma vez | sim |
| `em_desenvolvimento` | tem amostra, mas falta algum critério de consolidação (motivos listados) | sim |
| `consolidado` | todos os critérios (6 questões, 2 dias, limite conservador ≥ 0,45, últimos dias ≥ 0,70, retenção ≥ 0,70, sem erro em aberto, nível médio/difícil quando existe) | sim |

**Lacuna principal:** "sem dados" e "amostra insuficiente" são o mesmo estado. Só `evidence.answers` (0 × >0) os separa, e a tela mostra ambos como "Sem dados ainda". Separar é decisão de produto/tela, não feita aqui.

## Matriz de evidências
| Evidência | Entra? | Como |
|---|---|---|
| Acerto/erro | sim | acerto observado, descontado o chute (piso = 1/alternativas; padrão 0,25) e limite inferior de Wilson |
| Tentativa repetida no mesmo dia | não | só o 1º contato do dia por questão conta (`repeatsIgnored`) |
| Repetição em outro dia | sim | recuperação real; corrige erro em aberto |
| Confiança "chute" | sim | acerto vale 0,5; erro vale 1 |
| Dificuldade | parcial | só exibida por nível e na regra médio/difícil; sem peso no acerto |
| Formato | parcial | `open_text` excluído (autoavaliação); formatos sem alternativas (`optionCount` nulo) não têm piso de chute |
| Datas | sim | dias de estudo, últimos 2–3 dias, recência, retenção da revisão |
| Dados ausentes | sim | sem retenção (sem itens agendados) a regra de retenção não se aplica; sem questões no banco e sem resposta o tópico some |

## Perguntas da Issue
- Duplicadas inflam? **Não no mesmo dia** (testado). Em dias diferentes contam, por desenho.
- Poucas respostas dão falsa impressão? Abaixo de 4 distintas não há número. Com 4–5 distintas pode sair `fragil` ou `em_desenvolvimento`, nunca `consolidado`.
- Limites 4, 6, 2, 0,45, 0,7 etc. são heurísticas **sem calibração** (`config.ts`, `docs/pedagogia.md`). Não afirmamos que sejam a amostra mínima correta; mudar exige decisão do dono.

## Defeito corrigido
`evidence.answers` conta todas as respostas (com repetições), mas `evidence.correct` só o 1º contato do dia. Em `Subject.tsx` e `Stats.tsx` aparecia "X de Y respostas corretas" com Y inflado e percentual menor que o real. As telas agora usam `answers − repeatsIgnored`. API, banco e algoritmo não mudaram.

## Limites
- A decisão de separar "sem dados" de "amostra insuficiente" na interface fica em aberto (alternativas: rótulo novo na tela usando `evidence`; ou novo estado no modelo, que muda API).
- Não validei as telas no navegador neste ambiente.
