# Formatos de questão: matriz de cobertura (auditoria da Issue #18, 31/12/2026)

Fontes: `shared/interactions.ts` (tipos), `cms/validate.ts` (validação de autoria), `packages/convert.ts` (pacote → questão), `answers/formats.ts` (resposta gravada), `answers/grade.ts` (leitura e correção), `learning/attempts.ts` (lição e atividade), `review/service.ts` (revisão), `exams/service.ts` (simulado).

Legenda: **sim** = implementado e testado · **parcial** = funciona com ressalva · **não** = proposital · **doc** = só no formato/esquema, sem tela.

| Formato | Autoria (CMS) | Pacote `.studium` | Resposta (esquema) | Correção automática | Feedback | Lição/atividade | Revisão espaçada | Simulado |
|---|---|---|---|---|---|---|---|---|
| `multiple_choice` (4 ou 5) | sim | `single_choice` | sim | sim | sim | sim | sim | sim |
| `multiple_select` | sim | sim | sim (sem repetição) | sim, parcial por alternativa | sim | sim | sim | sim |
| `true_false` | sim | sim | sim | sim | sim | sim | sim | sim |
| `numeric` | sim | sim | sim (`raw` + `value`) | sim, com tolerância; "1.234" aceita as duas leituras | sim | sim | sim | sim |
| `short_text` | sim | `short_answer` | sim | sim, ignora caixa/acento salvo `caseSensitive` | sim | sim | sim | sim |
| `fill_blanks` | sim (exige `{{1}}…` em ordem) | `fill_blank` | sim | sim, parcial por lacuna | sim | sim | sim | sim |
| `matching` | sim | sim (chega embaralhado) | sim (sem repetir item da esquerda) | sim, parcial por par | sim | sim | sim | sim |
| `ordering` | sim | sim (chega embaralhado) | sim (sem repetir item) | sim, parcial por posição | sim | sim | sim | sim |
| `open_text` (discursiva) | sim | `essay` | sim | **não**: ninguém corrige | gabarito-modelo + autoavaliação (`selfGrade`) | sim, vale para concluir e dá XP uma vez | **não** (fora da fila) | **não** (recusada na publicação) |
| `flashcard` | doc | doc | sim (só no registro) | autoavaliação | — | **sem tela** | — | — |

## Respostas inválidas, vazias, duplicadas
- Forma errada, campo extra, posição fora de faixa, alternativa/par/item repetido: recusadas em `readAnswer` (400, nada gravado). Testes: `tests/interactions.test.ts`, `tests/answer-registry.test.ts`.
- Número de lacunas, pares ou itens diferente do da questão: recusado (400), não marcado como erro.
- Simulado: resposta `null` = em branco (vale zero, não é evidência de domínio). Repetir a mesma resposta em lição ou revisão devolve o registro anterior, sem novo XP.
- Texto digitado que não é número (`numeric`) é gravado como digitado (`value: null`) e corrigido como errado.

## Defeito corrigido nesta auditoria
- **Revisão com questão que virou discursiva:** se uma questão já agendada para revisão passasse a `open_text` (nova versão), ela continuava na fila e responder dava erro 500 (`gradeQuestion` devolve `null`). Agora `GOAL_FILTER` (`review/service.ts`) deixa discursiva fora da fila e da contagem, e responder a ela devolve 404 ("não está na sua revisão"). Teste: `tests/review.test.ts`.

## Limitações e bloqueios (não alterados)
- **Discursiva:** sem critério confiável de correção automática; permanece autoavaliação. Não se inventou regra pedagógica. Se um simulado já publicado contiver uma questão que depois virou discursiva, `close()` a conta como errada (não é anulada); a publicação já impede o caso comum.
- **Texto só com espaços** em `short_text`/`fill_blanks` passa no esquema do servidor (`min(1)` não faz `trim`) e é corrigido como errado; a tela impede o envio (`isComplete`). Mudar isso altera o que vira evidência de domínio: deixado para decisão do dono.
- **`flashcard`:** existe no registro de respostas, sem tela nem questão associada.
- **Dificuldade:** vem do campo `difficulty` da questão; nada a calibra automaticamente.
- Sem E2E novo: os existentes (`e2e-packages`, `e2e-question-rich`) cobrem lição; revisão e simulado têm cobertura de API.
