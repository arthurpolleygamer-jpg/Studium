# Auditoria do estado atual e plano priorizado (Issue #5)

Data: 30/12/2026. Ramo: `claude/issue-5-20261230-0414`. Entrega **somente de documentação**: nenhum código, esquema, migração, dependência, workflow ou configuração de segurança foi alterado.

## Como ler

Cada afirmação traz uma etiqueta:

- **[V] Verificado**: executei o comando ou li o código/teste citado nesta sessão.
- **[D] Documentado, não verificado**: consta em `progress.md`, `architecture.md` ou `docs/`, mas não reproduzi nem li o código que o sustenta.
- **[S] Sem evidência**: nada no checkout sustenta a afirmação.
- **[B] Bloqueio**: depende de algo que não está disponível aqui.

Limite desta auditoria: o repositório tem cerca de 17,8 mil linhas em `src/` (só `.ts`/`.tsx`), 815 testes e um `progress.md` de 669 linhas. Li por amostragem dirigida (pacotes, XP, domínio, pontos de entrada) e executei as verificações do repositório. **Não percorri todas as telas no navegador** nem li todos os módulos; onde digo "implementada" sem [V] de comportamento, é porque o código existe e a suíte passa, não porque eu validei o fluxo à mão.

## 1. Verificações executadas (ambiente: runner Linux, Node do runner, `npm ci` com rede)

| Comando | Resultado |
|---|---|
| `npm ci` | [V] concluiu; `found 0 vulnerabilities` |
| `npm run typecheck` | [V] sem erros (servidor e web) |
| `npx playwright install chromium` | [V] sem erro; Chromium já presente em `~/.cache/ms-playwright` |
| `npm test` | [V] **815 testes, 815 aprovados, 0 falhas, `skipped 0`** (≈ 493 s). Inclui os `e2e-*` em Chromium, portanto não foram pulados |
| `npm run build:web` | [V] concluiu; saída em `dist/web` |
| `npm run package:check` (sem argumento) | [V] só imprime o uso (`check <arquivo.studium>`); **não** valida nada sozinho. Não rodei `check` sobre um `.studium` real nesta entrega |

Não executei: varredura de acessibilidade avulsa, `engine:eval`, nem medições de desempenho. Não há comando `build` no `package.json` além de `build:web`.

Divergência de documentação [V]: `progress.md` registra "707 testes" no marco de 27/12 e depois mais testes; a suíte atual tem 815. Não há contagem anterior confiável para comparar além disso.

## 2. Versões históricas e marco-zero

A Issue exige preservar "o marco-zero e as três versões históricas".

- [V] O checkout tem **1 commit** (`git log --all` = 1; merge do PR #6), **nenhuma tag** (`git tag` vazio) e só os ramos `main` e o ramo de trabalho.
- [V] Não há arquivo, pasta ou documento no checkout que identifique o marco-zero nem as três versões (busca por "marco-zero", "versão histórica" e similares em `architecture.md`/`progress.md` sem resultado útil).
- [D] `progress.md` cita "o zip de 22/12" e uma perda de trabalho em 23/12. Isso sugere que houve versões anteriores fora do Git, mas o texto não as nomeia nem aponta onde estão.

**Conclusão: não é possível verificar a preservação.** Não crio tags, hashes ou arquivos que simulem essa preservação, e não reescrevo histórico.

Para verificar, preciso de pelo menos um destes, fornecido pelo dono:

1. Os identificadores (hash de commit, tag ou nome de ramo) de cada uma das quatro referências (marco-zero + três versões), **ou** os arquivos/zips originais com data e origem (por exemplo o zip de 22/12).
2. Soma de verificação (SHA-256) de cada arquivo recebido, para comprovar que não mudou.
3. Onde ficam guardados (repositório, release, armazenamento externo) e quem tem acesso.
4. Se forem do próprio Git: confirmação de que o histórico completo foi enviado a este repositório (hoje há só 1 commit, possivelmente por *squash* ou clone raso; não sei qual).

**Bloqueio [B]:** qualquer migração estrutural (ver §6) fica **condicionada** a essa evidência, como a Issue pede ("antes de migrações estruturais, documentar como as três versões são preservadas").

## 3. Classificação por frente

Legenda do estado: implementada / parcial / ausente / quebrada. "Quebrada" só se eu vi falhar; nada falhou nos testes.

### 3.1 Pacotes de conteúdo (.studium)

Estado: **parcial, bem avançada**.

- [V] Módulo `src/server/modules/packages/` (`reader`, `schema`, `check`, `plan`, `convert`, `link`, `paths`, `service`, `routes`, `guide`), 30 esquemas JSON em `docs/pacote/schemas/`, exemplo em `docs/pacote/exemplo/`, especificação em `docs/pacote/ESPECIFICACAO.md` (formato `1.1.0`, `package_version`, `content_version` por item).
- [V] Importação sempre como rascunho; "sem o próprio aprovador" é regra do fluxo editorial (`approve`/`publish` em `cms/revisions.ts`).
- [V] Testes: `tests/packages-format.test.ts`, `tests/packages-api.test.ts`, `tests/e2e-packages.test.ts` passaram na suíte.
- [V] Existe desfazer para **trilhas** aplicadas (`undoPath` em `paths.ts`).
- [D] Prévia, ligação de assuntos, importação seletiva e atualização sem duplicar (`progress.md`, 27/12).
- [V, ausência] Não encontrei no módulo `packages` busca por `rollback`/`reverter` de **uma importação inteira**, nem diff legível entre versões, nem tela de resolução de conflitos. Conflito existe só como `HttpError conflict` genérico.
- [D] Dívidas declaradas: importar atividades/avaliações/trilhas/pré-requisitos (parte resolvida no formato 1.1), exportar pacote a partir do STUDIUM, exportação CSV sem gabarito dos novos tipos.
- Risco: o campo `package_version` aceita qualquer texto? Não verifiquei a regra de comparação de versões (semântica de "mais antigo/mais novo"). **[S]**
- Preservação de progresso ao atualizar: [D] há testes de "passado" (`tests/past-answers.test.ts`, 4 testes) para questão editada; **não li** o teste que atualiza um pacote com tentativas existentes. Tratar como não verificado até ler/estender.

### 3.2 Aulas em seis etapas

Estado: **parcial** [D/S].

- [D] Aulas com blocos, Markdown/fórmulas sanitizados (DOMPurify, KaTeX), cenas de animação, áudio, atividades (`progress.md`).
- [S] Não achei no código um modelo explícito de seis etapas (introdução, explicação, demonstração, prática guiada, desafio, consolidação). Os blocos são livres (`block-*.schema.json`: `example`, `callout`, `question_reference` etc.), então a estrutura em etapas é convenção, não regra validada. Confirmar com busca específica antes de planejar.
- [S] Qualidade didática e factual do conteúdo semeado: não avaliada. Conteúdo demonstrativo precisa ser identificado como tal; há `docs/validacao.md` e `content-drafts/` mas não revisei se a marcação existe.

### 3.3 Questões e dificuldade adaptativa

Estado: **parcial**.

- [V] `src/shared/interactions.ts` e os esquemas listam 8 tipos (`single_choice`, `multiple_select`, `true_false`, `fill_blank`, `matching`, `ordering`, `numeric`, `short_answer`) mais `essay`.
- [D] Correção no servidor, uma só para lição/revisão/simulado (`answers/`); testes `interactions.test.ts`, `answer-registry.test.ts`.
- [D] Discursiva fora das métricas de domínio; não verifiquei o filtro no código.
- [V] A dificuldade no pacote tem 3 níveis (`basic|intermediate|advanced`) e no banco `facil|medio|dificil` (`convert.ts`, `LEVEL`). Escala simples, sem regra explícita de progressão gradual que eu tenha lido.
- [S] "Diagnóstico de erros" e "questões de transferência" como conceitos de modelo de dados: sem evidência.

### 3.4 Domínio, revisão e aprofundamento

Estado: **implementada em boa parte, heurística**.

- [V] `pedagogy/config.ts` define `MASTERY` com pesos de confiança (`certeza/duvida/chute/semInformacao`), estabilidade inicial, ganho por dificuldade; o código se declara "Heurística".
- [V] `docs/pedagogia.md` (127 linhas) descreve o modelo; `PEDAGOGY_VERSION = v2-heuristica` [D].
- [D] Revisão espaçada, desconto de chute por número de alternativas (migração 0020), testes `mastery*.test.ts`, `srs.test.ts`, `schedule.test.ts` (passaram).
- [D] Pré-requisitos e lacunas: etapa 6.4 "pausada"; 6.5–6.7 pendentes. Recomendações explicáveis: **parcial**.
- Risco: parâmetros sem calibração com dados reais [D, o próprio código diz heurística]. Evitar apresentar como medida validada.

### 3.5 Gamificação

Estado: **parcial**.

- [V] XP idempotente por construção: `xp_events` com `UNIQUE(user_id, kind, ref_id)` e `INSERT OR IGNORE` em `xp/service.ts` (`awardXp`). Três tipos de evento: `question_first_correct`, `lesson_first_pass`, `review_correct`.
- [V] Níveis (`xp/levels.ts`, `tests/levels.test.ts` passou). Metas e sequência: `goals/`, `study/` [D].
- [S] Conquistas, missões e recompensas: **não encontrei módulo** em `src/server/modules` (nenhum diretório de conquistas/missões; as buscas por "conquista"/"missão" só acertaram "permissão" e termos não relacionados, não conferi um a um). Tratar como ausentes até prova em contrário.
- [S] Teste de concorrência/fraude de XP (requisições simultâneas): não li; a restrição UNIQUE cobre a duplicidade, mas "explicar recompensas" ao aluno não foi verificado.

### 3.6 Organização e navegação

Estado: **parcial** [D].

- [V] Árvore curricular livre (`curriculum/nodes.ts`, migração `migrations-structure.ts`), trilhas, pré-requisitos (`curriculum/paths.ts`), `tests/curriculum-tree.test.ts`, `trail.test.ts`, `e2e-student-trail.test.ts` passaram.
- [D] A hierarquia exata Área→Disciplina→Unidade→Tópico→Microconteúdo: a árvore tem `node_type` livre; busca por "microconte" em `src/` e `docs/` não achou nada: **não há tipo "microconteúdo" nomeado** [V]; busca/filtros globais na tela do aluno: [S].

### 3.7 Medição e relatórios

Estado: **parcial**.

- [V] `analytics/` (DAU/WAU/MAU, retenção D1/D7/D30, abandono, ativação; coorte mínima 10), `cms/reports.ts` (cobertura, uso das questões); testes passaram.
- [D] "Concluído" × "dominado" já foi separado na interface (26/12).
- [S] Relatório do aluno por tópico com explicação de amostra insuficiente: etapa 6.6 está pendente no `progress.md`; não verifiquei se há versão parcial.

### 3.8 Animação e experiência visual

Estado: **parcial, com base boa**.

- [V] `prefers-reduced-motion` tratado em `ScenePlayer.tsx`, `scene.css` e `Trail.tsx`; há `tests/e2e-student-motion.test.ts` (passou).
- [D] Acessibilidade: `e2e-student-a11y`, `e2e-admin-a11y` com axe-core (passaram). Cobrem o que testam, não o produto inteiro.
- [B] iOS/Safari: o runner só tem Chromium. **Não dá para verificar Safari/iOS aqui.** Em `progress.md`, a voz "não foi ouvida em aparelho real".

### 3.9 Desempenho e qualidade

Estado: **parcial; sem medição**.

- [V] Typecheck, 815 testes, build do front passam; suíte demora ≈ 8 min.
- [S] Não há orçamento ou medição de desempenho (carregamento inicial, tamanho do bundle, consultas, listas grandes) registrados. O build mostra *source maps* e *chunks*, mas não medi tamanhos totais.
- [V] Dependências de runtime: `dompurify`, `jszip`, `katex`, `markdown-it`, `pdfjs-dist`, `react`, `react-dom`, `zod`. `architecture.md` fala em "zero dependências de runtime" para o servidor (decisão antiga); o `package.json` atual tem mais. Atualizar o texto do `architecture.md` é dívida de documentação [V].
- [D] Dívida citada no `architecture.md`: shim de tipos do React (`react-shim.d.ts`). [V] ainda existem `src/web/types/react-shim.d.ts` e `markdown-it-shim.d.ts`.

## 4. Riscos e dependências transversais

1. **Histórico ausente** (§2) bloqueia migrações estruturais.
2. **Decisões externas** (do dono): questão com 2 ou 3 alternativas; texto da nota pública de conteúdo com IA; quem revisa cada matéria; divisão free × pago provisória. Não decido por conta própria.
3. **Conteúdo factual**: sem especialista revisor, nenhum conteúdo novo pode ser dado como validado.
4. **Safari/iOS** sem ambiente de teste.
5. **Banco SQLite** (decisão registrada): escrita em instância única; relevante para importações grandes e para qualquer plano de escala.
6. Conclusões fortes sobre domínio com poucos dados: o modelo é heurístico; relatórios devem dizer isso.

## 5. Plano priorizado em PRs pequenos

Critério: impacto, risco, dependências. Nenhum PR abaixo faz merge automático.

| PR | Conteúdo | Depende de | Toca esquema/migração? |
|---|---|---|---|
| 1 (este) | Auditoria e plano (`docs/auditoria.md`, `progress.md`) | nada | não |
| 2 | **Pacotes: testes de preservação de progresso na atualização** (importar v1, o aluno responde, importar v2 com texto/gabarito alterado; conferir que tentativas, XP e histórico não mudam). Só testes, sem mudar código; se falhar, vira relato + correção separada | PR 1 | não |
| 3 | **Pacotes: diff legível entre versão instalada e pacote novo** na prévia (somente leitura, dados já existentes em `plan.ts`/`sameDraft`) | PR 2 | não (a confirmar) |
| 4 | Pacotes: regra explícita de comparação de `package_version` e mensagem de conflito acionável (rejeitar versão igual/mais antiga com erro claro) | PR 2 | não |
| 5 | Pacotes: rollback de uma importação (reverter rascunhos ainda não publicados) | decisão sobre o que "reverter" significa depois da publicação; **provável migração** | **sim** (exige proposta aprovada) |
| 6 | Conferência real do modelo de aula em seis etapas: busca no código, definição de convenção validável no pacote (aviso, não erro) | PR 1 | não |
| 7 | Revisão de auditoria de tipos de questão (matriz tipo × lição/revisão/simulado/exportação), corrigindo a exportação CSV sem gabarito dos novos tipos | PR 1 | não |
| 8 | Gamificação: conquistas/missões (**proposta** antes de código: custo, regras anti-fraude, texto das recompensas) | decisão de produto | sim |
| 9 | Relatório de domínio do aluno com "amostra insuficiente" explícita | PR 7 | a confirmar |
| 10 | Desempenho: baseline medido (tamanho do bundle, tempo da suíte, consultas lentas) antes de otimizar | nada | não |
| 11 | Safari/iOS: roteiro manual de verificação (precisa de aparelho do dono) | [B] aparelho | não |
| 12 | Migração estrutural (qualquer) | **evidência das versões históricas (§2)** | sim |

## 6. Frente escolhida para começar (sem decisão externa)

Seguindo a prioridade da Issue (fundação de pacotes), o primeiro passo independente e seguro é o **PR 2**: testes que provem, ou desmintam, que atualizar um pacote preserva tentativas, XP e histórico. Não exige migração, dependência nem decisão do dono. **Não foi iniciado nesta entrega**: o pedido era auditoria primeiro, e ler os testes de atualização existentes para não duplicá-los (CLAUDE.md: "entenda o que existe antes de criar") ainda está pendente. Fica registrado como próximo passo.

## 7. O que esta entrega não fez

- Não escrevi código de produto, nem testes novos.
- Não validei fluxos de tela à mão nem em largura de celular.
- Não verifiquei Safari/iOS.
- Não classifiquei como "quebrada" nenhuma frente: nenhuma verificação falhou, mas a suíte só prova o que ela testa.
- Não confirmei nem criei a preservação das versões históricas.
