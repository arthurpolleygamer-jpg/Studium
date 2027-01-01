# Flashcards: auditoria do fluxo do estudante (Issue #32)

**Conclusão: flashcard está apenas modelado.** Não existe fluxo de ponta a ponta. Nada foi implementado nesta entrega (só documento e testes).

## Mapa do que existe
| Peça | Onde | Estado |
|---|---|---|
| Formato de resposta `flashcard` (`recall`: `errei`/`dificil`/`bom`/`facil`) | `src/server/modules/answers/formats.ts` | existe, testado no registro |
| Linha `flashcard` em `answer_formats` | `src/server/db/migrations-structure.ts` | existe |
| Gravação em `answers` | `answers/apply.ts`, `answers/registry.ts` | funciona (só em teste) |
| Autoria (CMS) | `cms/validate.ts` (`interactionSchema`) | **não aceita** `flashcard` |
| Pacote `.studium` | `packages/schema.ts`, `check.ts`, `convert.ts` | **sem** bloco/tipo de cartão |
| Correção/leitura da resposta | `answers/grade.ts` (`gradeInteraction`, `readAnswer`) | **sem** caso `flashcard` |
| Telas, rotas de API, componentes | `src/web`, `src/server` | **nenhum** |
| Tabela de cartões / vínculo com tópico | — | **não existe** (sem tabela própria) |

## Evidências (`tests/flashcards-audit.test.ts`)
- O registro aceita só os quatro níveis de `recall` e recusa valor fora da lista, campo extra ou vazio.
- `validateQuestionData` recusa `interaction.format = 'flashcard'`: não há como criar cartão pelo CMS.
- Nenhum arquivo de `src/` (fora do registro e da migração) cita flashcard: sem tela nem rota.
- Uma resposta `flashcard` com `grade = null` não agenda revisão, não gera `answer_events` (evidência de domínio) e não dá XP; só conta o dia de estudo (`study_days`).

## Perguntas da Issue
- **Criação manual / por pacote, importação, vínculos, preservação de progresso:** não existe nada a auditar; não há entidade de cartão.
- **Caminho do estudante** (descobrir, estudar, revelar, avaliar, retomar): inexistente.
- **Métricas:** hoje cartões **não** entram em domínio, XP, revisão espaçada nem recomendação, porque não há como gerá-los e, se uma resposta for gravada sem correção, o registro a ignora nesses cálculos (teste acima). Se uma resposta for gravada *com* `grade`, ela seria tratada como qualquer outra; por isso o fluxo futuro deve mandar `grade = null`.
- **Estados vazios/erro/acessibilidade/mobile/iOS:** não se aplica, sem tela. Nada foi verificado no navegador; nenhuma alteração visual.

## Lacunas e riscos
1. Formato no banco e no código sem nenhum produtor nem consumidor (`docs/questoes-formatos.md` já registra "sem tela").
2. Autoavaliação (`recall`) não é acerto/erro: mapeá-la para `is_correct` criaria evidência de domínio sem regra validada.
3. Qualquer cartão em pacote exigiria mudar o contrato `.studium` (fora desta Issue e sujeito a aprovação).

## Proposta de fluxo mínimo (para decisão do dono; nada feito)
1. Decidir se cartão é **questão** com `interaction.format = 'flashcard'` (frente = enunciado, verso = explicação), reaproveitando tópico, versão e histórico, em vez de tabela nova.
2. Aceitar o formato na autoria e, só depois de aprovado, no pacote (mudança de contrato).
3. Tela única "Cartões do tópico": frente → revelar → 4 botões de `recall`; retomar pelos cartões sem resposta.
4. Gravar sempre com `grade = null` (fora de domínio, XP e revisão espaçada) até existir regra pedagógica validada. Qualquer uso em revisão espaçada é decisão separada.
5. Testes de API e de navegador (incluindo largura de celular) junto com a tela.

## Não alterado
Banco, migrações, algoritmos de domínio/dificuldade/revisão/recomendação/XP, contrato `.studium`, workflows e segurança. Nenhum bug inequívoco foi encontrado no fluxo atual, então nenhum código de produção mudou.
