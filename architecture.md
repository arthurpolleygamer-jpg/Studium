# STUDIUM: decisões de arquitetura

Documento vivo. Cada decisão tem contexto, escolha e consequência. Atualize ao mudar algo.

## Escopo do MVP

Recorte aprovado: **ENEM**, com poucas áreas (Matemática e Linguagens), sessão diária guiada,
repetição espaçada, XP/níveis e painel de progresso. Fora do MVP: IA generativa, ranking social,
simulados cronometrados, pagamentos, vestibulares e concursos (aparecem como "em breve").

## Stack

| Camada | Escolha | Por quê |
|---|---|---|
| Linguagem | TypeScript estrito (`strict`, `noUncheckedIndexedAccess`) | Mesmo tipo no servidor e no front (`src/shared`). |
| Servidor | Node 22 + `node:http`, roteador próprio (~100 linhas) | Zero dependências de runtime; superfície pequena e auditável. |
| Banco | **SQLite** via `node:sqlite` (arquivo, WAL, FKs ligadas) | Ver "Banco de dados" abaixo. |
| Validação | zod | Schemas na borda da API; erro vira HTTP 400 padronizado. |
| Front-end | React 19 + esbuild | Bundle único, sem servidor de desenvolvimento pesado. |
| Testes | `node:test` + `tsx` | Sem dependências; testes sobem o app real com banco em memória. |

### Banco de dados (decisão com ressalva)

O plano original citava PostgreSQL. O ambiente de desenvolvimento inicial **não tinha rede**
(sem `npm install`) e **não tinha driver de Postgres** para Node; o `node:sqlite` já vem no
Node 22. Escolhemos SQLite real (persistente em disco, transações, chaves estrangeiras,
migrações versionadas), **não** um mock em memória.

Consequências e mitigação:
- Toda lógica de dados fica em `src/server/modules/*/` atrás de funções de repositório; SQL
  não vaza para rotas. Migrar para Postgres = reescrever essa camada e as migrações.
- SQLite aguenta bem um servidor único e milhares de usuários ativos. **Não** serve para
  várias instâncias escrevendo ao mesmo tempo. Antes de escalar horizontalmente: migrar.
- `node:sqlite` ainda é "experimental" no Node 22 (a API é estável na prática; o aviso é
  suprimido com `--disable-warning=ExperimentalWarning`). Fixar `engines.node >= 22.13`.

### Tipagem de React (dívida conhecida)

Sem rede, `@types/react` não pôde ser instalado. `src/web/types/react-shim.d.ts` declara só o
subconjunto usado. **Ação:** assim que houver rede, `npm i -D @types/react @types/react-dom`
e apagar o shim.

### Dependências no ambiente sem rede

`scripts/link-sandbox-deps.sh` cria `node_modules` apontando para pacotes pré-instalados.
É um atalho do sandbox. `package.json` declara as dependências reais; em máquina normal,
`npm install` basta.

## Estrutura

```
src/
  server/
    index.ts        processo: config, banco, migrações, listen
    app.ts          servidor HTTP, cabeçalhos de segurança, erros, estáticos
    config.ts       variáveis de ambiente
    db/             conexão, runner de migrações, lista de migrações
    http/           roteador, erros padronizados, arquivos estáticos
    modules/        um diretório por domínio (auth, content, learning, ...)
  shared/           tipos de API usados por servidor e front
  web/              aplicação React
tests/              testes (sobem o app real)
scripts/            build do front, seed, utilitários
data/               arquivo SQLite (ignorado pelo git)
```

## Convenções

- **Erros**: `HttpError(status, code, message)`. O cliente recebe
  `{ "error": { "code", "message", "details" } }`. `code` é estável; `message` pode mudar.
  Erros inesperados viram 500 genérico; o detalhe fica só no log do servidor.
- **Migrações**: arquivo único `db/migrations.ts`, IDs com prefixo numérico. Cada migração
  roda em transação junto com seu registro. Nunca editar migração já aplicada.
- **Datas**: sempre ISO-8601 UTC no banco. "Dia" do estudante (sequência, meta diária) é
  calculado no fuso do usuário (`users.timezone`), nunca no do servidor.
- **Fonte da verdade**: o servidor corrige respostas, concede XP e agenda revisões. O cliente
  nunca informa se acertou nem quanto XP ganhou.

## Aprendizado, XP e revisão

- **Trilha:** `computeTrail` (pura) é a única fonte das regras de desbloqueio. Tópico liberado se
  não tem pré-requisito ou o pré-requisito foi dominado; lição disponível se a anterior foi concluída.
- **Correção no servidor:** o cliente envia só a posição escolhida. Catálogo, início de tentativa e
  fila de revisão nunca selecionam `is_correct` nem `explanation`; saem apenas após responder.
- **XP à prova de farm:** `xp_events` com `UNIQUE(user_id, kind, ref_id)` e `INSERT OR IGNORE`.
  Tipos: `question_first_correct` (10), `lesson_first_pass` (20), `review_correct` (5, `ref_id` = id
  da resposta de revisão; limitado pelo calendário, uma por questão por dia).
- **Idempotência:** reenviar resposta ou finalizar duas vezes devolve o resultado gravado.
  Uma tentativa aberta por usuário e lição (índice único parcial).
- **Revisão:** caixas de Leitner (`modules/review/schedule.ts`, pura). `due_date` é dia de
  calendário no fuso do aluno, não instante. Toda resposta (lição ou revisão) chama
  `scheduleAfterAnswer` dentro da mesma transação da resposta.
- **Dia do aluno:** `study_days` (questões por dia local) alimenta meta e sequência
  (`study/streak.ts`, pura). `users.timezone` é editável.
- **Relógio:** `AppDeps.clock` é injetado; o código de domínio recebe `now` por parâmetro.
  Testes controlam o tempo sem esperar nem mockar globais.

## Segurança

- Senhas: `scrypt` (node:crypto) com salt aleatório por usuário e comparação em tempo constante.
- Sessões: token aleatório de 32 bytes em cookie `HttpOnly; SameSite=Lax` (`Secure` em
  produção); no banco guardamos só o SHA-256 do token.
- CSRF: mutações exigem `Content-Type: application/json` (formulários cross-site não
  conseguem enviar) + `SameSite=Lax`.
- Login: limite de 10 tentativas por IP+e-mail a cada 15 min (429); resposta idêntica para
  "senha errada" e "e-mail inexistente", com scrypt executado nos dois casos (iguala o tempo).
  O **cadastro** revela se um e-mail já existe (409): troca consciente por UX melhor.
- **Limitação conhecida:** o IP vem de `socket.remoteAddress`. Atrás de proxy reverso todos
  os usuários pareceriam ter o mesmo IP. Ao publicar, adicionar opção `trustProxy` que leia
  `X-Forwarded-For` apenas do proxy confiável. O limitador também é em memória (1 processo).
- Cabeçalhos: CSP restritiva, `X-Frame-Options: DENY`, `nosniff`.
- Estáticos: proteção contra path traversal testada.
- Corpo de requisição limitado a 100 KB.

## Administração, papéis e auditoria

- Papel único por usuário: `student` (padrão), `teacher`, `reviewer`, `editor`, `admin`, `superadmin`.
- **Fonte única de acesso:** `modules/admin/permissions.ts` (`can`, `assignableRoles`,
  `canManageUser`). Rotas usam `requirePermission(deps, perm, handler)`; nenhuma decide por conta.
- Superadmin só nasce por `npm run admin:create` (local). A API nunca o concede; admin só concede
  papéis abaixo do seu e não gerencia admin/superadmin.
- `audit_log` é imutável (triggers abortam UPDATE/DELETE), guarda ids/papéis, nunca dado pessoal.
- Contas de equipe nascem com senha temporária (mostrada uma vez) e `must_change_password`.

## Fluxo editorial (CMS)

- **Publicação por projeção:** `lessons`/`questions` são a versão **publicada** (o que o aluno vê);
  `status` vivo = `published|archived`. O trabalho em andamento vive em `cms_revisions`
  (`draft → in_review → approved → published`, `superseded`, `discarded`) com dados em JSON.
- Uma revisão em aberto e uma publicada por entidade (índices únicos); ninguém aprova o que editou
  por último (CHECK no banco); validação ao enviar e ao publicar; publicar é transacional.
- Conteúdo editado pelo CMS trava a lição (`cms_locked`): o **seed** (carga inicial) não a
  sobrescreve. Alunos: filtro `status = 'published'` em trilha, tentativas, nota e revisão.
- **Taxonomia e mídia:** `question_banks` (direitos decididos por humano) bloqueiam questão oficial;
  `content_references` só valem verificadas; `lesson_blocks` em Markdown sem HTML ativo;
  `media` em BLOB validada por assinatura (≤2 MB, sem SVG), servida só se estiver em lição publicada.
- **API do CMS** (`modules/cms/routes.ts`): todas sob `requirePermission`; o serviço **também**
  confere permissão e escopo (defesa em profundidade). Professor: `teacher_subjects`; alvo
  desconhecido ou fora do escopo = negado. Upload/mídia: `ctx.readBytes` (limite em streaming,
  tipos que exigem preflight), imagem servida com `nosniff` + CSP `sandbox`.
- Catálogo do aluno oculta tópico/disciplina sem lição jogável e religa pré-requisitos.
- Formato único dos dados da revisão: `modules/cms/data.ts` (migração, seed e publicação coincidem).

## Modelo de conteúdo

```
CONHECIMENTO  curriculum_nodes (árvore livre) ── lessons ── questions ── question_options
                    └─ node_relations (exige / relacionado; pendente até outra pessoa confirmar)
TRILHA        goals ── learning_paths ── path_sections ── path_stages ── path_items ──▶ lessons
ALUNO         attempts ── answers ──▶ questions (com a versão respondida)
```

- **O conhecimento não sabe de provas nem de trilhas.** A trilha só guarda referências; a mesma lição serve a várias.
- **Profundidade livre.** Nenhuma regra conta níveis. O sistema reconhece só dois papéis (`node_types.role`): `subject` (acesso do
  professor) e `area` (agrupamento), em qualquer altura. Conteúdo só no último nível de cada ramo. Ciclos recusados por gatilho no banco.
- `curriculum_nodes.subject_id` é derivado (disciplina mais próxima); só `curriculum/nodes.ts` grava, e `checkTree` confere.
- **Estrela = `path_stages`.** Pré-requisitos (vários, de qualquer matéria), ordem e obrigatoriedade são da trilha. Um objetivo tem uma trilha publicada.
- **Concluir não é dominar.** `status: 'mastered'` na API da trilha significa *concluído*; o domínio vem só de `/api/mastery`. (Nome interno a trocar quando a trilha passar a mostrar domínio.)
- `path_items.lesson_version` registra a versão de quando a lição entrou; o aluno recebe sempre a publicada.
- O plano do código (`organize.ts`) não mexe no que a equipe editou.
- **Conteúdo vive no código** (`modules/content/enem.ts`), é validado (`validate.ts`) e
  gravado por `seedContent` a cada partida. Prós: revisável em pull request, testável,
  versionado. Contra: editar uma questão exige deploy. Um painel de edição fica pós-MVP.
- **Seed idempotente por chave estável** (slug / `questions.key`). Nunca apaga: questões
  removidas do código são apenas reportadas, porque podem ter progresso de alunos.
- **Respostas guardam a posição da alternativa**, não o id (ver migração `0002`), para que
  reescrever alternativas não quebre o histórico.
- **Integridade no banco, não só no código:** índice parcial único garante no máximo uma
  alternativa correta por questão; o validador exige exatamente uma.
- **Meta diária em questões** (`DAILY_QUESTION_TARGET`): 6/12/24 para 5/10/20 min, assumindo
  ~50 s por questão. O sistema não mede tempo real, então a interface não deve exibir "minutos
  estudados". Decisão pendente de aprovação (ver `progress.md`).
- **O catálogo nunca expõe enunciado, alternativas ou gabarito.** Isso só sai na tentativa de
  lição (Etapa 4) e o gabarito só depois de responder. Há teste de regressão para o vazamento.

## Conteúdo educacional

As questões do seed são **autorais (rascunho)**, escritas para validar o produto, e estão
marcadas com `source = 'Autoral STUDIUM (rascunho)'`. **Precisam de revisão pedagógica antes de
uso com alunos reais.** O banco comporta questões oficiais do INEP (provas públicas) com
`source` e `year` preenchidos; importá-las é tarefa pós-MVP.


## Fase 12.4 — Importação, exportação e backup

- `lib/csv.ts` e `lib/xlsx.ts`: leitores com limites (500 linhas, 40 colunas, 20 mil caracteres/célula; XLSX ≤ 2 MB, ≤ 20 MB descompactado
  pelo tamanho declarado antes de descompactar, DTD/ENTITY recusados, fórmulas nunca avaliadas).
- `cms/import.ts`: simulação → commit atômico, apenas `cms_revisions` em *draft* (`import_batches` liga o lote). Duplicados por enunciado normalizado
  na mesma lição (arquivo, vivo, rascunhos abertos).
- `cms/export.ts`: CSV com `'` antes de células que começam com `= + - @ tab CR` (revertido na reimportação).
- `cms/backup.ts`: `VACUUM INTO` (consistente com WAL), verificação (`integrity_check` + migrações conhecidas), restauração atômica só por CLI.


## Fase 12.5 — Painel e relatórios

`cms/reports.ts`: apenas agregados editoriais; escopo do professor por SQL (disciplinas atribuídas); coorte mínima `MIN_COHORT=10` estudantes distintos para qualquer métrica de uso.
Rotas em `cms/routes.ts`, todas sob `reports:read`.


## Fase 12.6a — Interface do painel

- `src/web/main.tsx` carrega `admin/AdminApp` por `import()` quando o caminho começa com `/admin` (esbuild `splitting`; `/admin.css` copiado no build).
- `admin/api.ts` (fetch + `ApiError` em pt-BR), `workflow.ts` (ações por papel/estado, pura e testada), `router.tsx`/`match-path.ts`, `session.tsx`, páginas em `admin/pages/`.
- Sem `dangerouslySetInnerHTML`: todo conteúdo vem como texto. O Markdown das aulas (12.6b) usará markdown-it com `html:false` + DOMPurify.
- Testes de navegador: `tests/e2e-admin.test.ts` compila o front para pasta temporária (`STUDIUM_WEB_OUT`) e usa Playwright; `STUDIUM_SHOTS=<dir>` salva screenshots.


## Fase 12.6b1 — Conteúdo vivo, aulas e Markdown

- `cms/content.ts` `listLive`: navegação do conteúdo vivo; editar = `POST /revisions` com `entityId` (copia o publicado para um rascunho; 1 aberto por conteúdo).
- Renderização de Markdown centralizada em `web/shared/render-markdown.ts` (reutilizada pelo app do estudante): 3 camadas (markdown-it sem HTML → DOMPurify → KaTeX com `trust:false`). Nunca usar `dangerouslySetInnerHTML`.
- Build copia `katex.min.css` e as fontes `woff2` para `/katex/`; CSP agora permite `font-src 'self'`.


## Fase 12.6b2 — Operação do painel

- `src/shared/permissions.ts`: matriz única usada por servidor e interface (`assignableRoles`, `canManageUser`, `canChangeRole`).
- Páginas `admin/pages/{ImportExport,Reports,Users,AuditBackups}.tsx`; a senha temporária fica só em estado de tela (nunca em storage/URL) e some ao dispensar ou recarregar.

## Fase 12.7 — Simulados
- `exams` (id, título, descrição, duração, status published|archived, version) + `exam_questions` (PK exam_id+position, UNIQUE exam_id+question_id). A tabela viva é a versão publicada; o trabalho fica em `cms_revisions` (`entity_type='exam'`, dados `{title, description, durationMinutes, questionIds[]}`).
- Validação em dois níveis: forma (`validateExamData`) e banco (questão publicada, lição publicada, direitos `cleared|licensed` se não autoral).
- Simulado não tem disciplina: `scope.ts` devolve `null` e papéis com escopo ficam de fora. O estudante faz a prova por `modules/exams` (Fase 8.4).

## Fase 13 — Indicadores de uso
- `analytics/metrics.ts`: funções calculadas sob demanda sobre `answer_events` + `users` (papel `student`); não há tabela de métricas. Definições e coorte mínima (10) vivem no próprio módulo e são devolvidas à interface.
- Resposta `Metric = ok | no_data(reason)`: a interface nunca precisa decidir entre zero e "sem dados".
- Acesso: `analytics:read` (admin/superadmin). Só agregados; qualquer métrica por aluno ou por segmento pequeno é proibida por desenho.

## Fase 15 — Monetização (sandbox)
- `PaymentProvider` (billing/provider.ts) é o único ponto de contato com o provedor: `createCheckout`, `cancelSubscription`, `verifyWebhook`. Hoje só `FakeProvider`. O resto do sistema usa estados locais.
- Estado de assinatura só muda por webhook assinado (exceto o marcador `cancel_at_period_end`, local). Idempotência: `billing_events` UNIQUE(provider, event_id), gravado na mesma transação do efeito.
- Acesso = `planOf()` (assinatura com período vigente); preços no banco (versionados); características e cotas por plano em `plans.ts` (PROVISÓRIO). Recurso novo pago ⇒ adicionar a `FEATURES` e checar `can()` na rota.
- Cotas: `quota_usage(user, feature, period)`; consumir ANTES de chamar o provedor de IA.
- Dados de cartão nunca entram: o pagamento ocorre na página do provedor.

## Fase 14 — Esteira de IA
- IA nunca escreve nas tabelas vivas: só cria `cms_revisions` em rascunho (`ai_job_id`). Publicar continua exigindo aprovar (outra pessoa + confirmação) e publicar.
- `LlmProvider` é o único contato com o modelo; `sandbox:true` ⇒ conteúdo bloqueado em aprovar/publicar. Provedor real = nova classe; cota/auditoria/validação já existem.
- Legislação: `legalProblems()` é a fonte única da regra de "pode sustentar conteúdo" (usada na geração, na validação de publicação e no relatório de desatualizadas).

## Motor de conteúdo (sem IA) — desenho e M0
**Pipeline:** upload → **extrair** (árvore normalizada) → **segmentar** (seções = tópicos/fases) → **detectar fatos** (definição, enumeração, par termo-definição, data/número, frase de lacuna; cada um com trecho de origem e confiança) → **gerar exercícios** (funções puras, determinísticas, semente fixa) → **verificar** (resposta única, sem vazamento, distratores do mesmo tipo, contexto suficiente, sem duplicata, mínimo de itens comparáveis) → **pontuar** (alta: lote; média: só se passar em todas as verificações; baixa: descartada com motivo) → **auditar amostra** do lote (15 itens; libera com ≥ 90%) → publicar em lote pelo fluxo de revisão do CMS.
**Contratos:** `DocTree` (`sources/types.ts`) é a única interface entre leitores e o resto; um novo formato (PDF) é só outro leitor. `extractDocument()` é a única porta de entrada. `EXTRACTOR_VERSION` permite reprocessar fontes antigas e comparar.
**Dados:** `source_documents` (M0). Virão `knowledge_items` (fatos, na M1, quando seu formato for conhecido — não foi criada antes para não fixar um esquema às cegas) e `card_reviews` (M5, chaveada por usuário+fato, reaproveitando a MESMA função de agendamento; `review_items` não é alterada).
**Exercícios não são gravados um a um:** são derivados dos fatos publicados com semente fixa (reprodutíveis).
**Qualidade medida, não presumida:** corpus de referência com fatos marcados por pessoa; testes de regressão calculam precisão e cobertura; cada lote guarda versão do motor e pontuações.
**Segurança do upload:** ver "Motor de conteúdo, Etapa M0" em `progress.md`. Regra de CSRF: endpoints que recebem corpo binário NUNCA aceitam `text/plain`, `multipart/form-data` ou `application/x-www-form-urlencoded`.

## Front-end do estudante (Fase 7)
`main.tsx` carrega o painel (`/admin/*`) ou o app do estudante sob demanda (chunks separados; estudante nunca baixa o código do painel). `src/web/shared/` guarda o que os dois usam (HTTP, roteador próprio sem dependência, componentes); `admin/*.ts` reexportam. Cada app injeta seu CSS (`/admin.css`, `/app.css`). Estados de sessão explícitos: erro de rede/servidor nunca é tratado como "deslogado". Mensagens de erro usam os detalhes por campo da API (`errorText`).

## App do estudante — design (7.0b)
Tokens vêm do artefato "STUDIUM Design" e vivem em `src/web/app/app.css` (variáveis CSS). Ícones/marcas em `src/web/app/icons.tsx`. Estado de entrada: welcome → login/register → onboarding → ready. A semana exibida é calculada no servidor (`weekOf`) no fuso do usuário.

## Conta: exportação e exclusão
`modules/account/{erase,export,routes}.ts`. A exclusão confia no `ON DELETE CASCADE` de `users`; ao criar tabela com dados da pessoa, declare a FK e inclua a tabela em `export.ts` (o teste cobra). `restoreBackup` chama `reapplyDeletions`, que casa id + data de criação para não atingir id reaproveitado.

## Número de alternativas e chute (Fase 8.5)
`MIN_OPTIONS`/`MAX_OPTIONS`/`OPTION_LETTERS` em `shared/question-text.ts` são a única definição de 4 ou 5. O número de alternativas é gravado **na resposta** (`option_count`), nunca lido da questão atual ao calcular domínio: editar conteúdo não reescreve a evidência passada.

## Painel da equipe: estrutura (Fase 8.5)
`Shell` (AdminApp) cuida de menu, título e foco; `sectionOf` diz a que item do menu cada tela pertence. Toda tabela passa por `Table` (cartões no celular, papéis ARIA explícitos) e todo grupo de filtros por `Filters`. Telas que leem `?filtro` usam `useLocationSearch`, nunca `location.search` direto. Editores usam `useUnsaved`. Ação nova na auditoria exige nome em `ACTION_LABEL` (há teste).

## Organização do conteúdo e leituras em memória (Fase 9.3)
Áreas agrupam matérias; unidades agrupam tópicos. O progresso prende-se ao tópico, então mudar unidades ou a matriz (outra prevista para 2028) não apaga nada. `units.reference` guarda o grupo da matriz oficial.
No app do aluno, telas de leitura usam `useData`, nunca `get` direto: a memória é esvaziada por `DATA_CHANGED` (toda gravação) e `SESSION_LOST`. Barras usam `Bar` (transform).

## Registro único de respostas (fase H)
- `answers/registry.ts` é o único que grava em `answers` (há teste que varre o código). `answers/apply.ts` reúne o que toda resposta provoca: agenda, dia de estudo, registro.
- Colunas comuns + `response` em JSON **validado por formato** (`answers/formats.ts`). Formato novo = linha em `answer_formats` + esquema. Só múltipla escolha tem tela hoje.
- Repetição: índice único (tentativa, questão). Correção: gatilho impede reescrever resposta corrigida. Prova: a escolha muda até a entrega (`recorded_at`).
- `answer_events` é uma visão: evidência = resposta que vale e já foi corrigida. O motor pedagógico só lê (há teste).
- Dependências em um sentido, sem círculo entre arquivos (há teste). `review/agenda.ts` não conhece lição nem prova.
- Plano, mapa e reversão: `docs/migracao-0022-0023.md`.

## Motor de materiais (0025)

Arquivo → blocos → itens → classificação → revisão humana → rascunho no CMS. Detalhes, regras e dívidas em `docs/motor.md`. Substitui o antigo módulo `sources` (leitor em árvore, removido). Dependência nova: `pdfjs-dist` (Apache-2.0), usada no servidor para ler e no painel, sob demanda, para mostrar a página do PDF.

## Pacotes educacionais `.studium` (0027)

Formato público em `docs/pacote/ESPECIFICACAO.md`; esquemas em `docs/pacote/schemas` (gerados de `modules/packages/schema.ts` por `npm run package:schemas`, com teste que acusa desatualização).

- **Um CMS só.** O pacote vira RASCUNHO em `cms_revisions` e segue revisão → aprovação → publicação como qualquer conteúdo. Não há segunda árvore nem segundo renderizador: a prévia usa `LessonPreview`/`QuestionPreview`, os mesmos da revisão.
- **Caminho:** `reader` (ZIP seguro) → `check` (puro: esquema, referências, gabarito) → `plan` (compara com o banco, só lê) → `service.importPackage` (executa o mesmo plano, tudo ou nada) → `link` (chamado ao publicar).
- **Identidade:** `package_id` + `content_id` → conteúdo (`package_items`). É o que evita duplicar. Título, arquivo e posição nunca identificam.
- **O que mudou** é decidido pela impressão do conteúdo, não pela versão declarada; a versão só diz qual é mais nova.
- **Questão antes da aula:** no mesmo pacote, a questão pode ser revisada antes de a aula existir, mas publicar exige a aula publicada (`lesson_not_published`). Ao publicar a aula, `link` entrega o endereço dela às questões.
- **IA externa:** `cms_revisions.external_ai`. Sem declaração de ferramenta, trata como IA. Aprovar exige confirmação de leitura; o aluno vê o aviso de apoio de IA.
- **Aprovação em lote** só vale para rascunho idêntico à prévia deste envio; se mudou depois, precisa ser aberto.
- **Segurança:** leitura em worker, 30 MB / 80 MB aberto / 3.000 arquivos, descompactação para no tamanho declarado, sem caminho externo, atalho, nome repetido, script ou SVG como imagem. O envio não muda nem é apagado (gatilhos).
- **Guardado, ainda não usado:** traduções, referências, vídeo dentro do pacote e múltipla escolha fora de 4 ou 5 alternativas.

## Aulas interativas e todos os tipos de questão (0028)

- **Tipos de questão:** `questions.interaction` (JSON, nulo = múltipla escolha) guarda o objeto `Interaction` de `shared/interactions.ts`. `publicView` é a única forma de mandá-lo ao aluno antes da resposta. Correção por regra em `answers/grade.ts`, a mesma para lição, revisão e simulado.
- **Discursiva:** ninguém corrige pela pessoa. Ela compara com o modelo (`/self-grade`). Dá XP uma vez; fica fora da revisão, do domínio e das provas.
- **Atividade** = lição com `role = 'activity'`. `lesson_shared_questions` reaproveita questões sem copiá-las; a view `lesson_questions` é de onde se lê o questionário. **Avaliação** = simulado.
- **Animação** = dados (`shared/scene.ts`): seis cenas, etapas, controles, desafios. Validada no servidor (`cms/scene.ts`), desenhada por `web/shared/ScenePlayer.tsx`. Expressões passam por um interpretador próprio: não há `eval`, e a política de segurança da página o proibiria.
- **O que tocar** é regra fixa: gravação da etapa, depois voz do aparelho em português, depois só texto. O som curto vem do autor ou do que a etapa faz. Nada toca antes de a pessoa pedir.
- **Áudio** em `audio_files` (BLOB, até 10 MB, conferido pelo conteúdo), entregue em intervalos (o iPhone exige). O aluno só baixa o que está em lição publicada (`lesson_audio`).
- **Dependências na publicação:** atividade e prova guardam os `content_id` das questões e os resolvem ao publicar (`packages/link.ts`).
- **Trilha do pacote** (`packages/paths.ts`): encaixa na atual, substitui ou cria objetivo novo, pela mesma função que grava qualquer trilha. Pode ser desfeita enquanto ninguém mexer depois.
