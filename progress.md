# STUDIUM: andamento

Atualizado ao fim de cada etapa. Decisões técnicas em `architecture.md`.

## Como rodar

```bash
bash scripts/link-sandbox-deps.sh   # só em ambiente sem rede; senão: npm install
npm run typecheck
npm test
npm start                           # compila o front e sobe em http://localhost:3000
```

## Etapas

| # | Etapa | Estado |
|---|---|---|
| 1 | Fundação (estrutura, banco, migrações, servidor, testes) | ✅ concluída |
| 2 | Autenticação | ✅ concluída |
| 3 | Objetivos e conteúdo | ✅ concluída (API; telas na Etapa 6) |
| 4 | Trilhas, lições, XP e níveis | ✅ concluída (API) |
| 5 | Revisão espaçada, sequência, meta diária e "hoje" (API) | ✅ concluída (API) |
| F6 | **Motor de aprendizagem inteligente** (ver `docs/pedagogia.md`) | 🔄 em andamento |
| 6.1 | Registro de respostas | ✅ |
| 6.2 | Modelo de domínio por tópico | ✅ |
| 6.3 | Repetição espaçada adaptativa | ✅ |
| 6.4 | Pré-requisitos e lacunas | ⏳ pausada (Fase 12 solicitada) |
| 6.5 | Plano de recuperação | ⏳ |
| 6.6 | Relatório pedagógico | ⏳ |
| 6.7 | Documentação e retrospecto | ⏳ |
| F12 | **CMS educacional e painel administrativo** | 🔄 em andamento |
| 12.0 | Papéis, permissões, auditoria e bloqueio de estudantes | ✅ |
| 12.1 | Revisões, status editorial, filtro de publicado, seed como carga inicial | ✅ |
| 12.2 | Bancos/direitos, referências, metadados da questão, blocos de aula, imagens | ✅ |
| 12.3 | API editorial (revisões, estrutura, bancos/referências, mídia), escopo do professor, conteúdo da aula para o aluno | ✅ |
| 12.4 | Importação CSV/XLSX (simulação + commit atômico, só rascunhos), exportação CSV, backup/restauração | ✅ |
| 12.5 | Painel editorial e relatórios (cobertura, uso das questões) — API; gestão de usuários já vinha da 12.0 | ✅ |
| 12.6a | Interface do painel `/admin`: login/troca de senha, painel, fila de revisões com ações, editor de questões | ✅ |
| 12.6b1 | Conteúdo publicado (editar a partir do vivo, arquivar/restaurar), editor de aulas com Markdown+fórmulas sanitizados, upload de imagem | ✅ |
| 12.6b2 | Importação com prévia, exportação, relatórios, equipe, auditoria e backups na interface | ✅ |
| 12.7 | Autoria de simulados no CMS (entidade `exam`, mesmo fluxo de revisão/publicação; ainda não exposta ao estudante) | ✅ |
| 12.8 | Demonstração ponta a ponta: disciplina+tópico+aula+questão só chegam ao estudante após publicação | ✅ |
| 13.0 | Serviço de indicadores (DAU/WAU/MAU, retenção D1/D7/D30, abandono 14d, ativação) a partir de `answer_events`; coorte mínima 10 | ✅ |
| 13.1 | API `/api/admin/analytics` (`analytics:read`, só admin/superadmin) + tela "Indicadores de uso" | ✅ |
| 15.0 | Planos/direitos de acesso (`can`), catálogo de preços versionado, cotas de IA atômicas | ✅ (divisão free × pago PROVISÓRIA) |
| 15.1 | PaymentProvider + provedor de teste, checkout, webhook assinado e idempotente, cancelamento | ✅ sandbox |
| 15.2 | Gestão de preços (admin, auditada), `GET /api/me/entitlements`, `/api/billing/plans` | ✅ |
| 14.0 | Contrato `LlmProvider` independente de fornecedor + provedor de teste; registro de cada chamada (`ai_jobs`), limite diário por pessoa | ✅ (sem provedor real) |
| 14.1 | Fontes legais versionadas: vigência declarada, texto datado, verificação por outra pessoa (180 dias); texto que cita lei exige fonte vigente | ✅ |
| 14.2 | Geração de RASCUNHOS de questões por IA (nunca publica) | ✅ |
| 14.3 | Revisão humana obrigatória (confirmação de leitura), telas "Gerar com IA" e "Fontes legais" | ✅ |
| 14.4 | Marca `aiAssisted` até o estudante (texto da nota pública: pendente de decisão) | ✅ API |
| 13–15 | Analytics, esteira de conteúdo com IA, monetização (ordem aprovada: 13.0–13.1, 15.0–15.2, 14.0–14.4) | ✅ |
| M0 | **Motor de conteúdo (sem IA)**: upload seguro de .md/.txt/.docx, árvore normalizada, fontes com direitos declarados | ✅ |
| M1 | Segmentação, termos-chave, detectores de fatos + corpus de referência com métricas | ⏳ |
| M2 | Perfil de lei (artigo, parágrafo, inciso, alínea) | ⏳ |
| M3 | Geradores de exercício + verificações automáticas (resposta única, distratores) | ⏳ |
| M4 | Pontuação de confiança, lotes e auditoria por amostra (meta 90%), publicação em lote | ⏳ |
| M5 | Trilha (níveis/fases), XP, `card_reviews` e repetição espaçada dos cartões | ⏳ |
| M6 | Autocorreção a partir das respostas dos alunos | ⏳ |
| M7 | PDF (exige `pdftotext` no servidor; PDF escaneado recusado) | ⏳ |
| 7.0 | App do estudante: base compartilhada, entrar/criar conta, objetivo, tela "Hoje" | ✅ |
| 7.1 | Trilha (matérias, tópicos, lições, estados) | ⏳ |
| 7.2 | Lição e questões (conteúdo, resposta, explicação, XP) — o núcleo | ⏳ |
| 7.3 | Resultado da lição e revisão espaçada | ⏳ |
| 7.4 | Progresso/domínio, perfil e configurações | ⏳ |
| 7.5 | Planos/assinatura e nota pública de IA (precisa de decisões suas) | ⏳ |
| 7.6 | Acessibilidade e E2E completo (celular e desktop) | ⏳ |

## Etapa 1: Fundação ✅

**Feito:** projeto TypeScript estrito; SQLite persistente com runner de migrações transacional;
servidor HTTP com roteador, erros padronizados, cabeçalhos de segurança e arquivos estáticos
(com proteção contra path traversal); build do front com esbuild; helpers de teste que sobem
o app real.

**Testes:** 11 passando (migrações: idempotência, FKs, rollback, ordem, persistência em
arquivo; HTTP: health, 404/405, cabeçalhos; estáticos: SPA, 404, traversal).

**Problemas / dívidas:**
- Sem rede: Postgres trocado por SQLite (ver `architecture.md`).
- Sem `@types/react`: shim local temporário (ver `architecture.md`).

## Etapa 2: Autenticação ✅

**Feito:** `POST /api/auth/register|login|logout`, `GET /api/auth/me`. Senhas com scrypt + salt
por usuário (parâmetros gravados no hash); sessões com token aleatório em cookie
`HttpOnly; SameSite=Lax`, guardando só o SHA-256 no banco; expiração e limpeza de sessões;
limite de tentativas de login; validação com zod; `requireAuth` para proteger rotas.

**Testes:** 36 passando no total (25 novos: hash/verificação, Unicode, cookies, limitador,
sessões no banco incluindo expiração, e a API: cadastro, e-mail duplicado sem diferenciar
maiúsculas, validação por campo, fuso inválido, login, resposta idêntica para senha errada
e e-mail inexistente, 429, logout com replay de cookie, cookie forjado, 415, JSON malformado,
413). **Verificação por mutação:** quebrei de propósito a checagem de senha e a expiração;
3 testes falharam como esperado. Teste manual com servidor real: a sessão sobrevive ao
reinício do processo.

**Etapa 3: Objetivos e conteúdo ✅**

**Feito:** migração `0002` (goals, user_goals, subjects, topics, lessons, questions,
question_options); conteúdo ENEM autoral (Matemática 3 tópicos, Linguagens 2 tópicos, 10
lições, 40 questões); validador de integridade; seed idempotente que roda a cada partida;
`GET /api/goals` (público), `GET|PUT /api/me/goal`, `GET /api/catalog`.

**Testes:** 96 passando no total (60 novos). Destaques: conferência independente do gabarito
de matemática (19 cálculos recomputados em código); validador cobrindo cada tipo de erro de
autoria; seed idempotente, com reordenação, correção de gabarito mantendo IDs e rollback;
catálogo sem vazamento de respostas; isolamento entre usuários; limites de datas por fuso.
**Defeito encontrado e corrigido pelos testes:** só 2 de 40 respostas corretas estavam na
alternativa A (agora 10/12/9/9). **Mutações** (4, compiláveis e isoladas) foram todas
detectadas pelo teste esperado. Verificação manual com servidor real: persistência após
reinício e seed idempotente em 3 execuções.

**Problemas / decisões pendentes de aprovação:** ver seção abaixo.

## Etapa 4: Trilhas, lições, XP e níveis ✅

**Construído:** estado da trilha calculado por uma única função pura (`computeTrail`); tentativas
de lição corrigidas no servidor (o cliente só envia `{questionId, position}`); aprovação a 70%;
XP de 10 por questão acertada **pela primeira vez** e bônus de 20 por lição aprovada pela primeira
vez, garantidos por `UNIQUE(user_id, kind, ref_id)` no banco; níveis `50·n·(n−1)` e patentes;
eventos de resultado (estrela acesa, tópico liberado, subiu de nível).
**API:** `GET /api/trail`, `GET /api/me/xp`, `POST /api/lessons/:id/attempts`,
`POST /api/attempts/:id/answers`, `POST /api/attempts/:id/finish`.
**Testes:** 142 no total ao fim da etapa (46 novos: níveis com propriedade em 0–30 000 XP, regras
de desbloqueio, e fluxos HTTP completos: aprovação, reprovação, refazer sem farmar XP,
idempotência, isolamento entre usuários, persistência após reinício). **Mutações** (5, isoladas):
bônus sem trava no banco, `lesson_locked` removido, reenvio trocando resposta, tentativa de outro
usuário acessível, limiar 70→80; todas detectadas. Servidor real com banco em arquivo: fluxo
completo e XP preservado após reinício.

## Etapa 5: Revisão espaçada, sequência, meta diária ✅

**Construído:** toda questão respondida entra na revisão (caixas de Leitner 0–5; intervalos
1/3/7/14/30/60 dias). Erro volta à caixa 0; acerto vencido sobe; acerto **antes do prazo não sobe**
(refazer a lição em sequência não "treina" a revisão). Sequência de dias e meta diária (em
questões) calculadas no **fuso do aluno**. Relógio injetável (`deps.clock`) para testar dias sem
esperar. Fuso editável.
**API:** `GET /api/today`, `GET /api/review`, `POST /api/review/answers`, `PUT /api/me/timezone`.
**Migração:** `0004_review_study_days` (`review_items`, `review_answers`, `study_days`).
**Testes:** 173 no total (31 novos: regras puras, propriedade da sequência contra implementação
independente em 500 casos, fluxos HTTP com fuso de Boa Vista). **Mutações** (6): acerto fora do
prazo subindo caixa, sequência sem tolerância ao dia em curso, lição sem alimentar a revisão,
`not_due` removido, dia em UTC, XP para erro; todas detectadas.
**Problemas encontrados:** 3 falhas de teste eram artefato (linhas do `node:sqlite` têm protótipo
nulo) e 1 era erro do teste (tentativa aberta é retomada). Nenhum defeito de produto.
**Desvio do plano:** Leitner no lugar de SM-2 (SM-2 exige nota de facilidade 0–5 que a múltipla
escolha não produz de forma honesta). Recomendo manter; reavaliar com dados reais.
**Refatoração:** lógica pura da sequência separada do acesso ao banco (`study/service.ts`).

**Limitações conhecidas (Etapa 5):**
- Dá para estender a sequência alternando o fuso. Sem ranking/prêmio, risco baixo; **antes de
  qualquer ranking, limitar trocas de fuso**.
- Refazer lições conta para a meta diária (é prática real, mas não é conteúdo novo).
- Acerto em revisão volta amanhã se errado; não reaparece na mesma sessão (diferente do Anki).
- Dados de respostas anteriores à migração 0004 não geram dias de estudo retroativos (sem usuários reais ainda).

**Interface (fase de design do ciclo):** ainda não há interface para avaliar: `web/main.tsx` é um
placeholder. A avaliação visual acontece na Etapa 6, contra o design aprovado.

## Fase 6, Etapa 6.1: Registro de respostas ✅

**Aprovado pelo responsável:** modelo de estabilidade próprio (não FSRS), coleta opcional de confiança e
tempo, rascunho de conteúdo pedagógico e do grafo de pré-requisitos para revisão. Direito
Constitucional fica para quando houver especialista; o motor é validado com ENEM e alunos sintéticos.
**Construído:** migração `0005_answer_events` com preenchimento do histórico; `recordAnswerEvent`
chamado dentro da transação de resposta de lição e de revisão; campos opcionais `confidence` e
`elapsedMs` nas duas rotas de resposta (compatível: clientes antigos continuam funcionando).
**Testes:** 184 no total (11 novos), incluindo migração real do estado 0004 para 0005 com histórico.
**Mutações** (6): revisão sem evento, sinais ignorados, `prev_event_at` nulo, confiança sem
validação, backfill sem `prev_event_at`, dificuldade errada; todas detectadas.
**Problemas encontrados:** nenhum defeito. Limitação documentada: dia local de respostas antigas
aproximado por UTC.

## Fase 6, Etapa 6.2: Modelo de domínio por tópico ✅

**Construído:** `computeMastery` (pura) com 5 componentes separados e estados decididos por regras
(`sem evidência`, `frágil`, `em desenvolvimento`, `consolidado`), cada um com `reasons`;
parâmetros versionados em `pedagogy/config.ts`; `GET /api/mastery`. Documentado em `docs/pedagogia.md`.
**Testes:** 213 no total (29 novos): casos de regra, propriedades (um acerto nunca piora e um erro
nunca melhora a estimativa em 600 histórias aleatórias; Wilson monótono) e HTTP com relógio e fuso.
**Mutações** (10): 9 detectadas de primeira. **A M2 (ignorar "erro em aberto") sobreviveu**: o teste
original tinha um erro que derrubava outros critérios, deixando a regra redundante. Reescrevi o
teste para isolar a regra e a mutação passou a ser detectada.
**Defeito de desenho encontrado na revisão:** refazer a mesma questão no mesmo dia (após ver a
resposta) inflava o domínio. Corrigido: só o primeiro contato do dia conta; repetições aparecem em
`repeatsIgnored`. Mutação própria confirmada.
**Limitação:** 8 questões por tópico; ver `docs/pedagogia.md`.

## Fase 6, Etapa 6.3: Repetição espaçada adaptativa ✅

**Construído:** modelo de estabilidade por item (puro), personalização individual com encolhimento,
migração `0006` (caixas → estabilidade, sem mudar nenhuma data), tabela `srs_observations`,
retenção estimada no domínio do tópico, `personalization` em `GET /api/review`.
**Testes:** 239 no total (26 novos), com alunos sintéticos e migração real. **Mutações** (9): todas
detectadas. **Problemas encontrados:** (1) a estimativa de personalização subestima quem retém muito
bem (documentado, não escondido; os testes afirmam o que o modelo garante); (2) 4 testes meus
supunham "dobra" e ignoravam o ajuste por dificuldade e erros; corrigidos com fórmula independente.
**Mudança de API:** `box` → `stabilityDays`/`intervalDays` (sem clientes ainda).

## Fase 12, Etapa 12.0: Papéis, permissões e auditoria ✅

**Construído:** migração `0007` (`users.role/active/must_change_password`, `audit_log` só de
acréscimo por triggers do banco); matriz única de permissões (`modules/admin/permissions.ts`);
`requirePermission` (401 sem sessão, 403 sem permissão — estudantes recebem 403 em toda rota
`/api/admin/*`); conta desativada perde a sessão na hora; senha temporária bloqueia tudo exceto
`/api/auth/me`, troca de senha e logout; `POST /api/auth/change-password` (revoga outras sessões);
API: `GET /api/admin/me`, `GET|POST /api/admin/users`, `PUT …/:id/role`, `POST …/:id/disable|enable|reset-password`,
`GET /api/admin/audit`; script `npm run admin:create` (único caminho para superadmin).
**Regras:** cadastro público sempre cria `student`; ninguém concede papel acima do seu; admin não
mexe em admin/superadmin; ninguém altera/desativa a si mesmo; último superadmin ativo protegido
(defesa em profundidade, testada no serviço); mudança de papel/desativação/reset revogam sessões;
senha temporária mostrada uma vez, nunca gravada em claro nem na auditoria; auditoria sem e-mail/nome.
**Testes:** 266 no total (27 novos), incluindo migração real de estado parcial e matriz escrita à mão.
**Mutações** (19): todas detectadas após reforço. **Problemas encontrados:** (1) 5 mutações
sobreviveram na primeira rodada (sessão inativa, último superadmin, auto-alteração) porque meus
testes eram mal desenhados — reescritos; (2) o "último superadmin" é inalcançável pela API (o
ator já seria um superadmin ativo), por isso a regra é testada direto no serviço; (3) meu teste de
fumaça do script gravou no banco de dev por usar a variável errada (`STUDIUM_DB`); removi o arquivo
criado por mim (continha só a conta de teste).
**Limitações:** papéis ainda não restringem conteúdo (não há API de conteúdo; vem em 12.1–12.3);
`Professor` por disciplina entra na 12.3; auditoria ainda sem login de equipe (a incluir).

## Fase 12, Etapa 12.1: Revisões, status editorial e publicação ✅

**Construído:** migração `0008` (`lessons/questions.status|version`, `lessons.cms_locked`, tabela
`cms_revisions` com CHECKs/índices únicos no banco; todo conteúdo existente vira **publicado v1**,
com JSON idêntico ao instantâneo feito pelo código); serviço editorial (`modules/cms/revisions.ts`):
rascunho → em revisão → aprovado → publicado, devolução com motivo, descarte, arquivar/restaurar;
publicação **por projeção** (transacional, revalida, versiona, supersede a anterior, trava a lição);
regras de publicação puras (`cms/validate.ts`: exatamente 4 alternativas, 1 correta, distintas,
explicação sem "alternativa B", dificuldade e origem); aluno só vê **publicado** (trilha,
contagem, tentativas, nota, fila de revisão); seed virou **carga inicial**: não toca lições que o
CMS editou, não ressuscita arquivadas, mantém a revisão v1 sincronizada.
**Sem rotas HTTP ainda** (vêm na 12.3, com escopo por disciplina do professor); o serviço já aplica
as permissões da matriz.
**Testes:** 296 no total (30 novos). Os 40 itens reais já cumprem as regras de publicação.
**Mutações** (38 + 4 no banco): todas detectadas após reforço.
**Problemas encontrados:** (1) 3 testes antigos de migração semeavam conteúdo em esquema antigo e
quebraram; criei `seedLegacyContent` em vez de enfraquecer o seed; (2) 2 mutações sobreviveram
(concluir lição arquivada com tudo respondido; seed puxando de volta questão movida pelo CMS) —
testes adicionados; (3) um filtro `cms.%` no seed era código morto (equivalente) — removido; (4) uma
rodada de mutações estourou o tempo e deixou o seed mutado; detectei pela suíte, restaurei do backup
e conferi 293 verdes.
**Decisões de comportamento (documentadas):** lição arquivada no meio de uma tentativa → 409
`lesson_unavailable` (respostas já dadas ficam guardadas, sem XP de conclusão); questão arquivada
sai da nota e da contagem; lição sem questão publicada não aparece na trilha; respostas antigas
mantêm a correção da época se o gabarito mudar; mover lição de tópico ainda é recusado.
**Limitações:** regras de origem oficial (banco/ano) e metadados vêm na 12.2; só lições e questões
têm fluxo editorial (tópicos/disciplinas na 12.3); alunos com tentativa aberta em lição
publicada→editada veem as questões novas ao retomar.

## Fase 12, Etapa 12.2: Bancos, referências, blocos de aula e imagens ✅

**Construído:** migração `0009` (`question_banks` com situação de direitos, `content_references` +
`question_references`, `media` BLOB, `lesson_blocks`, colunas `origin/bank_id/year` em `questions`;
conteúdo atual → autoral do banco "Autoral STUDIUM"; cópias v1 ganham os campos novos).
Regras de publicação novas: questão **oficial/adaptada** exige banco + ano e banco com direitos
`cleared|licensed` (decisão humana, com nota, auditada; revalidada na publicação — revogar o
parecer barra o que estava aprovado); autoral só com banco autoral; referência só se **verificada
por outra pessoa**; blocos (texto/exemplo/destaque/imagem, ≤60, ≤10 000 caracteres) sem HTML ativo
(`<script>`, `<iframe>`, handlers `on…=` dentro de tag, `javascript:`, `data:text/html`); imagem
existente. Imagens: PNG/JPEG/WebP **pelo conteúdo** (assinatura), ≤2 MB (também no banco), alt
obrigatório, dedupe por SHA-256, SVG/GIF/HTML/PDF recusados; aluno só vê imagem de lição publicada.
**Testes:** 313 no total (17 novos); migração testada a partir de banco legado real (JSON da v1 ==
instantâneo do código). **Mutações:** 25 testadas; 1 sobrevivente era equivalente (cláusula
redundante) e foi removida.
**Problemas encontrados:** nenhum falhou na primeira execução dos testes novos; verifiquei por
mutação que eles realmente detectam (todas as 24 não equivalentes caem). O filtro de HTML foi
refinado para não bloquear texto legítimo ("ondas = oscilações", "a < b").
**Limitações:** ainda sem rotas HTTP (upload/serviço de imagem, leitura de blocos pelo aluno e
CRUD de bancos/referências entram na 12.3); o corpo Markdown é validado aqui e **sanitizado também
no cliente** quando houver UI; limite de corpo HTTP atual (100 KB) precisará de rota específica
para upload (≤2 MB); sem exclusão de mídia/referência/banco.

## Fase 12, Etapa 12.3: API editorial e escopo do professor ✅

**Construído:** migração `0010` (`teacher_subjects`); escopo por disciplina aplicado no serviço
(criar, editar, enviar, ler, listar; alvo desconhecido = negado; mover para outra disciplina =
negado; fora do escopo a revisão responde 404, não 403); gestão de disciplinas/tópicos
(`structure:manage`, slug validado, pré-requisito do mesmo objetivo); atribuição de disciplinas a
professores (admin+). **Rotas** (todas por papel; estudante 403, anônimo 401, testado rota a rota):
`/api/admin/structure`, `subjects`, `topics`, `users/:id/subjects`, `revisions` (+ `submit`,
`approve`, `return`, `publish`, `discard`), `lessons|questions/:id/archive|restore`, `banks`
(+ `rights`), `references` (+ `verify`), `media`; para o aluno: `GET /api/lessons/:id/content`
(blocos publicados) e `GET /api/media/:id`. Infra HTTP: upload binário (`readBytes`, ≤2 MB, só
`image/*`/octet-stream → exige preflight CORS, mitiga CSRF; alt em `X-Alt-Text`), resposta binária
com `nosniff`, CSP `default-src 'none'; sandbox` e ETag; aluno só vê imagem de lição publicada.
**Bug de produto achado pelos testes e corrigido:** disciplinas/tópicos sem lição jogável (novos do
CMS ou esvaziados por arquivamento) apareciam vazios na trilha; agora somem, e quem dependia de
um tópico oculto herda o pré-requisito dele (a trilha não trava).
**Testes:** 333 no total (20 novos). **Mutações:** 31 rodadas (+ reforço); 3 equivalentes
documentadas: checagem de `Content-Length` (otimização; o limite em streaming e o do serviço
dão o mesmo resultado externo), limite em streaming (memória; o serviço ainda recusa >2 MB) e
`nosniff` duplicado (já global, removido da rota).
**Problemas encontrados:** (1) bug da trilha acima; (2) teste antigo assumia professor sem
disciplina podendo rascunhar — agora corretamente negado; (3) usei como nome de disciplina de teste
"Física", que já existe no conteúdo; renomeei para "Astronomia".
**Limitações:** professor lê qualquer imagem (não vinculada a disciplina); atribuições de
disciplina não são limpas se o papel mudar; novas disciplinas do seed adicionadas depois de
disciplinas do CMS não colidem (sem UNIQUE de posição), mas a ordem pode ficar misturada; sem
exclusão de itens; UI só na 12.6.

### Decisões que aguardam aprovação do responsável pelo produto

1. **SQLite em vez de PostgreSQL** (Etapa 1). Recomendação: manter no MVP e migrar para
   Postgres antes de múltiplas instâncias.
2. **Meta diária em "questões", não em "minutos"** (Etapa 3). O design aprovado mostrava
   minutos, mas o sistema não mede tempo real de estudo; exibir minutos seria informação
   inventada. Recomendação: meta em questões (6/12/24 para 5/10/20 min).
3. **Conteúdo é rascunho autoral.** Precisa de revisão pedagógica antes de alunos reais.

**Próximo:** Etapa 6, interface web ligada a esta API.

**Dívidas anteriores:** IP do limitador vem do socket (precisa `trustProxy` atrás de proxy);
limitador em memória. Ambos registrados em `architecture.md`. Ainda não há recuperação de
senha nem verificação de e-mail (fora do MVP; exige serviço de e-mail).


## Fase 12, Etapa 12.4: importação, exportação e backup ✅

**Feito:** importação de questões (CSV com `;`/`,`/tab, UTF-8 ou Windows-1252; XLSX somente leitura, detectado pelo conteúdo);
sempre **simula** primeiro (`POST /api/admin/import/questions`), só grava com `?commit=1` e **tudo-ou-nada**; cria apenas
*rascunhos* (passam pela revisão normal), com lote rastreável (`import_batches`) e auditoria. Exportação CSV
(`GET /api/admin/export/questions`) com neutralização de fórmulas; professor só vê suas disciplinas. Backup consistente
(`VACUUM INTO`, 0600, retenção, verificação de integridade) via API (`/api/admin/backups`, sem download) e CLI
(`npm run db:backup`, `db:restore -- --file … --confirm`, restauração só pela CLI com servidor parado, mantém cópia `.before-restore`).
**Testes:** 26 novos (359 no total, todos verdes). Mutações verificadas: limites, DTD, zip bomb, neutralização, retenção, commit
explícito, UTF-8 estrito. Equivalentes documentados: checagem de permissão no serviço (a rota já exige; defesa em profundidade) e
`integrity_check` (arquivo corrompido já falha ao abrir/consultar → 422 de qualquer forma).
**Problemas:** nome de arquivo perdia acentos → agora preserva letras Unicode. **Pendências:** `jszip` é a única dependência nova.


## Fase 12, Etapa 12.5: painel e relatórios editoriais ✅

**Feito:** `GET /api/admin/dashboard` (revisões abertas por situação, fila de revisão e idade da mais antiga, "meus" rascunhos/devolvidos,
totais vivos por dificuldade, publicações editoriais nos últimos 7 dias), `GET /api/admin/reports/coverage` (por disciplina/tópico/lição; sinaliza
tópico invisível ao aluno e lição com < 3 questões) e `GET /api/admin/reports/question-usage` (acerto agregado). Permissão `reports:read`;
professor só vê suas disciplinas (sem atribuição = vazio). **Privacidade:** sem dados individuais; estatística só com ≥ 10 estudantes distintos,
senão `null` ("sem dados", nunca 0%). Gestão de usuários da equipe (senha temporária única, troca obrigatória) já estava pronta desde a 12.0.
**Testes:** 8 novos (367 no total). **Problema real achado:** revisões da carga inicial do seed contavam como "publicadas na semana" → agora só publicação com publicador.
Mutações: coorte, escopo, limites 95%/3 questões, idade da fila, "meus" detectadas; equivalente: permissão no serviço (rota já exige); limite exato 20% ("difícil demais") sem teste.


## Fase 12, Etapa 12.6a: interface do painel (`/admin`) ✅

**Feito:** SPA React carregada sob demanda em `/admin` (estudantes não baixam esse código; build com code-splitting). Login da equipe, troca obrigatória
de senha temporária, painel, lista de revisões com filtros, detalhe com ações do fluxo (enviar, aprovar, devolver com motivo, publicar com confirmação,
descartar), editor de questões (lição, 4 alternativas, explicação, origem/banco/ano/referências); erros do servidor aparecem na tela. Botões só aparecem para
quem pode (`workflow.ts`, espelha o servidor; **o servidor continua sendo quem decide**). Conteúdo renderizado como texto (React escapa), nada de HTML cru.
**Testes:** 14 novos (381 no total): 8 unitários do fluxo/utilitários + 6 E2E em Chromium (fluxo editor→revisor→admin→publicado verificando o banco;
validação na tela; texto com `<script>/<img onerror>` não executa; troca forçada de senha; estudante sem acesso; celular sem rolagem horizontal). Revisão visual por screenshots
(corrigido o cabeçalho no celular). Mutações no fluxo (5/5 detectadas). Os E2E pulam sem falhar se Playwright/Chromium não existirem.
**Problemas:** o teste do autor esperava dica "outra pessoa precisa aprovar" para editor, mas editor nem revisa (a dica só aparece a quem revisa — correto, teste corrigido);
`matchPath` movido para arquivo sem JSX para ser testável. **Dependência dev nova:** `playwright` (só testes). **Fica para 12.6b:** editar conteúdo já publicado,
aulas e Markdown (markdown-it/dompurify/katex), importação/exportação/relatórios/usuários/auditoria/backup na interface.


## Fase 12, Etapa 12.6b1: conteúdo publicado e editor de aulas ✅

**Feito:** `GET /api/admin/content` (aulas/questões vivas, filtros status/lição/busca com `%`/`_` literais, escopo do professor, marca "rascunho em aberto");
tela **Conteúdo publicado** (Editar = cria rascunho a partir do vivo; Arquivar/Restaurar com confirmação, só quem publica); **editor de aulas** (tópico, título, resumo, XP,
blocos texto/exemplo/destaque/imagem, reordenar/remover, prévia); upload de imagem com texto alternativo obrigatório; detalhe de aula renderiza o Markdown.
**Markdown seguro** (`web/shared/render-markdown.ts`): markdown-it `html:false` → DOMPurify com lista fechada (sem img/style/script, só links http(s)/mailto/#, `rel=noopener`)
→ KaTeX só depois, `trust:false`. Fórmulas `$x^2$` e `$$…$$`; "R$ 5 e R$ 10" continua texto. CSS/fontes do KaTeX servidos pelo próprio servidor (CSP `font-src 'self'`).
**Testes:** 8 novos (389 no total): 4 do servidor + 4 E2E em Chromium (corpus de ataques: `<script>`, `onerror`, `javascript:`, `data:`, `\href`, `\url`, `<iframe>`, `<style>`, imagem remota, título de link malicioso;
criar aula com imagem real e arquivo falso recusado; editar publicado → nova versão v+1; arquivar/restaurar com cancelamento). Mutações do sanitizador: 5 de 7 detectadas
(html:true, remover DOMPurify, trust:true, hook rel, permitir img); 2 equivalentes (markdown-it já recusa `javascript:` e, com `html:false`, tags perigosas nunca chegam ao DOMPurify — camadas redundantes por desenho).
**Bugs reais achados pelos testes:** (1) DOMPurify apagava o TeX (validava como URL) → `ADD_URI_SAFE_ATTR`; (2) `$$…$$` no meio da frase não era fórmula; (3) arquivo `markdown.ts` colidia com `Markdown.tsx` →
renomeado `render-markdown.ts`; (4) reescolher o mesmo arquivo após erro não disparava o upload → input é limpo após cada escolha.
**Dependências de produção (aprovadas antes):** markdown-it, dompurify, katex.


## Fase 12, Etapa 12.6b2: importação, relatórios, equipe, auditoria e backups na interface ✅

**Feito:** telas `/admin/importar` (modelo CSV, simulação com tabela de problemas por linha, confirmação só sem erros, cria rascunhos; exportação por download),
`/admin/relatorios` (cobertura + uso das questões com "sem dados" abaixo da coorte), `/admin/equipe` (criar com senha temporária mostrada uma única vez, redefinir, desativar/reativar,
mudar papel, disciplinas do professor; controles seguem a matriz de permissões), `/admin/auditoria` (registro de ações + criar backup; sem download). Menu e rotas escondem o que o papel não pode; o servidor segue decidindo.
A matriz de permissões foi movida para `src/shared/permissions.ts` (o servidor re-exporta do caminho antigo) para a interface usar as mesmas regras.
**Testes:** 6 E2E novos (395 no total): importação com problemas → corrigida → confirmada → duplicados; exportação com BOM; equipe (senha única, login com ela, redefinir invalida a antiga,
conta desativada recebe 403, sem botões sobre superadmin/si mesmo, admin não concede superadmin); sem permissão (menu oculto + 403 da API); relatórios (30% com 10 estudantes, "sem dados", sem identificação);
auditoria/backup (arquivo 0600, sem download, senha nunca na auditoria). Mutações na interface: 4/4 detectadas. Revisão visual por screenshots.
**Problemas:** erros de expectativa dos testes (desativada = 403 `account_disabled`, não 401; reusar o mesmo nome de arquivo alterado derrubava o upload no navegador).
**Com isto a Fase 12.6 está completa.** Pendentes da Fase 12: 12.7 (simulados), 12.8 (demonstração).

## Fase 12, Etapa 12.7: autoria de simulados ✅

**Feito:** o STUDIUM não tinha simulado algum (nem tela do aluno, nem tabela), então esta etapa cria a entidade e a autoria — **simulados são guardados e publicados no CMS, mas ainda NÃO aparecem para estudantes**; a tela de prova cronometrada é uma fase futura (sem pontuação/TRI/seções por enquanto).
- Migração `0012_exams`: tabelas `exams` e `exam_questions` (ordem por `position`, 0-based) e recriação de `cms_revisions` para aceitar `entity_type='exam'` (dados e 5 índices preservados).
- Simulado = título, descrição, duração (5–360 min) e 1–200 questões **publicadas**, sem repetição, com direitos do banco em dia. Mesmo fluxo: rascunho → revisão → aprovação (nunca o próprio autor) → publicação (projeção versionada). Editar um publicado gera v+1.
- Arquivar/restaurar; restaurar é bloqueado (409 `exam_has_unpublished_questions`) se alguma questão saiu do ar. A lista mostra quantas questões estão fora do ar.
- Professor (escopo por disciplina) não vê nem cria simulados (atravessam disciplinas). Painel conta simulados publicados.
- API: `entityType='exam'` nas revisões, `/api/admin/exams/:id/archive|restore`, filtro `ids=1,2,3` em `/api/admin/content`.
- Interface: "Novo simulado", editor com busca/adicionar/subir/descer/remover, aba "Simulados", detalhe da revisão com a lista de questões.
**Testes:** 11 novos (406 no total): 9 de servidor (projeção ordenada, v2, validação de limites/duplicadas/inexistente/arquivada/direitos, arquivar/restaurar+409, autoaprovação, escopo do professor, listagem+`ids`, painel, migração) e E2E no Chromium (montar, reordenar, enviar, aprovar, publicar, arquivar) + `moveItem`. Mutações: 5/5 detectadas. Revisão visual por screenshots.
**Problemas:** erros de expectativa nos testes (posição 0-based, colunas `origin`/`rights_status`, rota do painel); helpers do editor movidos para arquivo sem JSX por causa do typecheck.
**Pendente da Fase 12:** 12.8 (demonstração ponta a ponta).

## Fase 12, Etapa 12.8: demonstração ponta a ponta ✅

**Feito:** `tests/demo-publish.test.ts` percorre, só por HTTP, o ciclo real: admin cria disciplina e tópico (editor recebe 403); editor cria a aula, revisor aprova, admin publica; depois a questão. Em cada degrau o estudante é consultado (catálogo, conteúdo da aula, início de tentativa): **rascunho/em revisão/aprovado não aparecem; aula publicada sem questão publicada também não** (regra já existente: não jogável); só com aula e questão publicadas o estudante vê, lê e joga — e o gabarito não vem antes de responder. Arquivar a questão ou a aula tira do catálogo e do conteúdo; restaurar devolve. Aluno não publica (403).
**Testes:** 407 no total, todos passando. Mutações: 3/4 detectadas de imediato (catálogo ignorando status da aula; conteúdo ignorando status; EXISTS de questão publicada — esta só após acrescentar o passo "arquivar questão"); a mutação no contador `questionCount` é só exibição e não afeta visibilidade (documentada).
**Observação:** a demonstração é automatizada (dados de teste), não foi criado conteúdo fictício no banco real.
**Com isto a Fase 12 (CMS) está completa.** Próxima: Fase 13.0–13.1 (Analytics).

## Fase 13, Etapas 13.0–13.1: indicadores de uso ✅

**Decisão de engenharia (desvio do roteiro, para sua ciência):** não criei a tabela `activity_events`. `answer_events` já é o registro único, só de acréscimo e idempotente (UNIQUE(source, source_id)) de toda resposta, e "ativo = respondeu ≥ 1 questão" sai direto dela; cadastro vem de `users`. Uma segunda tabela seria uma segunda fonte de verdade que poderia divergir. Se um dia quisermos medir eventos que hoje não existem (ex.: abrir o app), cria-se a tabela então.
**Feito:** `modules/analytics/metrics.ts` calcula sob demanda (nada gravado): DAU/WAU/MAU, hábito (DAU/MAU), retenção D1/D7/D30 (só quem já completou a janela), abandono (sem resposta nos últimos 14 dias, entre quem tem ≥ 14 dias de uso), ativação (respondeu em até 7 dias do cadastro) e série de 30 dias. Só estudantes (equipe fora). Taxas com base < 10 → "sem dados" (motivo: base pequena, ou ninguém completou a janela ainda); nunca zero fingindo ser dado. Nova permissão `analytics:read` (admin e superadmin; professor, revisor e editor não); a resposta é só agregada (sem id, nome ou e-mail), `Cache-Control: no-store` (aplicado globalmente pelo servidor; teste garante). Tela `/admin/indicadores` com definições escritas na própria página.
**Testes:** 416 no total (9 novos): cenário calculado à mão, fronteiras (9 vs 10 de coorte, 29/30 dias, 6/7 dias, 7º/8º dia da ativação, 12-06 vs 12-07 no abandono), equipe ignorada, idempotência, permissões por papel, ausência de vazamento de dados individuais, E2E no Chromium (vazio → "Sem dados"; com 12 estudantes → números; editor sem menu). Mutações: 9 detectadas + 1 equivalente (cabeçalho duplicado removido) (a de ativação só após acrescentar o teste de fronteira). Revisão visual por screenshot: achei que "Sem dados" dava motivo errado ("base pequena" com 12 alunos) → corrigido com motivo próprio.
**Limitações declaradas:** data do cadastro em UTC (aproximação de ≤ 1 dia na ativação); "hoje" é o dia UTC do servidor e parcial; ainda não há login/abertura de app como evento. Sem funis por disciplina ainda.

## Fase 15, Etapas 15.0–15.2: monetização em sandbox ✅

**Nada é cobrado de verdade.** O provedor é um *provedor de teste*: a cobrança só "acontece" quando alguém com o segredo do webhook assina um evento. Por padrão os pagamentos ficam **desligados** (`STUDIUM_BILLING_PROVIDER` ausente); `fake` exige `STUDIUM_BILLING_WEBHOOK_SECRET` com 16+ caracteres, senão continua desligado.
**Feito:**
- **Dados** (migração `0013_billing`): `prices` (versionado, só de acréscimo; índice garante um único preço vigente por plano/intervalo), `subscriptions` (só referências opacas do provedor, **nenhum dado de cartão**; no máximo 1 assinatura aberta por pessoa), `billing_events` (UNIQUE provedor+id do evento), `quota_usage`.
- **Direitos de acesso** (`billing/entitlements.ts`, fonte única `can(db, user, feature)`): Plus vale para assinatura `active`/`past_due`/`canceled` com período ainda não vencido; `pending`/`expired` nunca dão acesso; vencido volta ao gratuito. Falha de pagamento ou cancelamento mantêm o acesso até o fim do período já pago.
- **Cota de IA**: pedidos por dia no fuso do aluno, consumo atômico (um UPDATE condicional; negado não incrementa); `resetsAt` na virada do dia local.
- **Checkout**: o servidor decide o preço (cliente não envia valor); cria assinatura *pendente*; só o webhook assinado ativa. O preço fica travado no que a pessoa viu no checkout mesmo se o catálogo mudar depois.
- **Webhook** (`POST /api/billing/webhook/:provider`): HMAC-SHA256 sobre o corpo cru (`Studium-Signature: t=…,v1=…`), comparação em tempo constante, janela de 5 min (passado e futuro), só `application/json` ≤ 64 KB, esquema estrito; deduplicado por (provedor, id) na mesma transação que aplica o efeito; período nunca encurta; evento de assinatura cancelada não a ressuscita; referência desconhecida → 200 registrada como ignorada; pagamento de checkout já expirado com outro em aberto → `needs_manual_review` (nada some em silêncio).
- **Admin**: `GET/POST /api/admin/billing/prices` (nova permissão `billing:manage`, só admin/superadmin), auditado (valor novo e anterior). Duas publicações no mesmo instante ou relógio que volta geram linha do tempo válida (achei e corrigi um erro 500 aqui durante os testes).
- **Cliente**: `GET /api/billing/plans` (público; informa `sandbox`, `provisional`, `paymentsEnabled`), `GET /api/me/entitlements`, `POST /api/billing/checkout`, `POST /api/billing/cancel`.
**Testes:** 436 no total (20 novos em `tests/billing.test.ts`). Mutações de segurança 8/8 detectadas (comparação da assinatura, janela de tempo, valor absoluto da janela, deduplicação, encurtar período, `>` vs `>=` do vencimento, `pending` dando acesso, cota não atômica) + a do preço sobreposto.
**Ainda NÃO existe (honestidade):** tela do estudante para assinar (depende da interface web, Fase 7); nenhuma funcionalidade usa `can()`/cota ainda — simulados não estão expostos ao estudante e não há IA; provedor real; nota fiscal; reembolso; período de teste; cobrança por falha/dunning. Divisão free × pago, preços e limites de cota são **provisórios** (`billing/plans.ts`).

## Fase 14, Etapas 14.0–14.4: esteira de conteúdo com IA ✅

**Nenhuma IA real está ligada.** Só existe o contrato (`LlmProvider`) e um provedor de TESTE que escreve texto de marcação ("[TESTE] …"); o sistema recusa aprovar ou publicar qualquer coisa gerada por provedor de teste (409 `sandbox_ai_content`). IA desligada por padrão (`STUDIUM_AI_PROVIDER` ausente); `fake` liga só o provedor de teste.
**Princípios aplicados:** a IA só cria rascunhos; revisão humana obrigatória; saída do modelo é texto não confiável; legislação nunca é presumida vigente.
- **14.0** `ai/llm.ts` (contrato), `ai/fake-llm.ts`, tabela `ai_jobs` (quem pediu, provedor/modelo, `sandbox`, versão do prompt, tokens, resultado, saída bruta só no banco — nunca devolvida pela API). Limite de 20 gerações por pessoa por dia (UTC), atômico; falha do provedor devolve a cota.
- **14.1** Fontes legais (`cms/legal.ts`, colunas novas em `content_references`): uma fonte do tipo lei só sustenta conteúdo publicado se tiver norma + situação **em vigor** + data do texto consolidado + verificação por **outra pessoa** (quem cadastrou ou alterou não verifica) com no máximo **180 dias**. Alterar qualquer dado zera a verificação. Texto de questão que cita lei (heurística ampla: "art. N", "Lei N", decreto, CF/88, súmula, CLT…) exige ao menos uma fonte legal utilizável. Relatório `GET /api/admin/legal/stale` lista questões **já publicadas** cuja fonte foi revogada/substituída ou cuja verificação venceu (a decisão de arquivar é humana).
- **14.2** `POST /api/admin/ai/question-drafts` (permissão nova `ai:generate`: professor [só disciplina atribuída], editor, admin, superadmin): 1–5 questões por pedido a partir do material da lição; prompt trata material e observação como dado e remove tags de delimitação; saída validada por esquema estrito + regras do CMS (4 alternativas distintas, sem HTML ativo…); itens inválidos são descartados com o motivo; os válidos viram **rascunhos** com autor = quem pediu e `ai_job_id`.
- **14.3** Aprovar rascunho de IA exige `confirmAiReview: true` (checkbox "Li e conferi…" na tela) e **outra pessoa** que não o autor; fica na auditoria. Telas: "Gerar com IA" (aviso de provedor de teste, histórico) e "Fontes legais" (cadastro, vigência, verificação, alerta de questões afetadas). Banner "Gerado com ajuda de IA" na revisão.
- **14.4** `questions.ai_assisted` (a marca nunca é removida, nem quando uma pessoa edita depois) e `aiAssisted` nos payloads de lição e de revisão do estudante. **A nota pública para o estudante ainda não existe**: falta sua decisão sobre o texto e a interface web (Fase 7).
**Lacuna encontrada e corrigida:** prompt/explicação/alternativas de questão **não** recusavam HTML ativo (só os blocos de aula recusavam). Agora recusam, para qualquer origem (pessoa, IA, importação).
**Testes:** 458+ no total (23 de IA/fontes legais + 2 E2E no Chromium). Mutações: 11/11 detectadas (confirmação de leitura, bloqueio de provedor de teste na aprovação e na publicação, marca de IA, validade de 180 dias, status de vigência, exigência de fonte para texto de lei, quem alterou não verifica, devolução de cota, HTML em questão, limite diário).
**Limitações declaradas:** sem provedor real (custódia de chave, orçamento e provedor pendentes); a heurística de "texto jurídico" pode errar nos dois sentidos (pede fonte a mais ou deixa passar redação incomum) — por isso a revisão humana continua obrigatória; a fonte legal informa vigência, mas **a plataforma não consulta o Planalto**: a verificação é humana; `aiAssisted` na fila de revisão do estudante não tem teste próprio (mesma lógica da lição, conferida só pelo typecheck).

## Motor de conteúdo, Etapa M0 (leitura de documentos) ✅

**Decisão de produto (você, em 21/12):** em vez de ligar uma IA, o administrador envia material (texto, artigo, lei, apostila) e um motor DETERMINÍSTICO o transforma em níveis, fases e exercícios (cartões estilo Anki, relacionar, escolher, completar, digitar). Revisão **por exceção**: o motor pontua cada item; o administrador audita uma amostra do lote (meta de 90% de acerto), não item por item. A IA (Fase 14) continua no código, desligada, como detector opcional futuro.
**O que a M0 entrega:**
- Tabela `source_documents` (migração 0015): guarda o **arquivo original** (proveniência e reprocessamento), a árvore extraída, estatísticas, avisos, `extractor_version` e os **direitos declarados** (própria / licenciada / domínio público / autorizada; observação obrigatória exceto "própria", também por CHECK no banco).
- Leitores puros: Markdown (títulos, Setext, listas, tabelas de pipe, negrito, links só com o texto), TXT (parágrafos, títulos por palavra-chave + número/romano, numeração e caixa alta; listas por hífen, `a)` e `I -`), DOCX (estilos de título, `outlineLvl`, listas pelo `numbering.xml` identificadas por `abstractNum`, tabelas com `gridSpan`, negrito, texto apagado ignorado). Saída: `DocTree` (título, títulos, parágrafos, listas, tabelas; negrito como intervalos).
- API: `POST /api/admin/sources` (corpo = arquivo; metadados na query; `sources:manage` = editor, admin, superadmin), `GET /api/admin/sources` e `/:id` (`content:read`; professor só vê as disciplinas atribuídas, fora do escopo = 404).
- Segurança: Content-Type só `text/markdown`, `.docx` ou `octet-stream` (**`text/plain` recusado**: é tipo "simples" de CORS e permitiria envio por formulário de outro site); formato decidido pelo CONTEÚDO (zip só vale com extensão .docx); 5 MB; zip bomb (limite de bytes descompactados pelo tamanho declarado), macros (`vbaProject.bin`, `macroEnabled`) recusadas, DTD/ENTITY recusados, caminhos `..` recusados; nome do arquivo saneado; link de Markdown perde o endereço; auditoria sem o conteúdo; duplicata (mesmo SHA-256) → 409.
- **Nada é descartado em silêncio:** imagens, caixas de texto e controles ignorados geram `warnings` na fonte.
**Testes:** 519 no total (58 novos: 43 de leitores, 15 de API). Mutações: 17/17 detectadas (2 só depois de reforçar testes; "w:del percorrido" sozinha é equivalente, pois texto apagado usa `w:delText`, então testei o ramo inteiro). Conferência com Word **de verdade** (pandoc e LibreOffice): achou um defeito que meus arquivos de teste não tinham — o LibreOffice grava um `numId` por item da mesma lista numerada, e a lista saía quebrada. Corrigido (lista = `abstractNum`) e coberto por teste.
**Limitações declaradas:** só o PRIMEIRO nível de lista no DOCX é lido (aninhamento é achatado, também em Markdown); cabeçalhos, rodapés, notas, caixas de texto e sumário automático são ignorados (com aviso); em TXT, "título" é heurística (linha sozinha em CAIXA ALTA ou com palavra-chave) e será medida com material real na M1; HTML bruto no arquivo permanece como texto (a validação do CMS o recusa quando virar conteúdo); sem tela de upload ainda (API pronta); sem PDF (M7). A árvore ainda não vira exercício: isso é a M1–M3. **Falta seu material real** para medir a qualidade.

## Fase 7, Etapa 7.0: app do estudante, começo ✅

**Decisão:** o motor de conteúdo (M1 em diante) foi adiado a seu pedido; a ordem aprovada leva à Fase 7.
**O que existe:**
- Base compartilhada em `src/web/shared/` (cliente HTTP, roteador, componentes). Os arquivos do painel viraram reexportações: o painel não mudou e seus testes continuam passando.
- `src/web/app/`: `App` (sessão: carregando / anônimo / erro / senha temporária de equipe / objetivo / pronto), `Auth` (entrar e criar conta; o fuso do navegador vai no cadastro), `Onboarding` (objetivo, 5/10/20 min, data da prova opcional; objetivos "em breve" aparecem desabilitados), `Today` (meta do dia, sequência, revisões pendentes, nível/XP, próxima lição). Tudo vem de `/api/today`, `/api/goals`, `/api/me/goal`: **nenhum número inventado**.
- Mobile-first (`app.css`, mesmos tokens do painel): alvos de toque ≥ 44 px, foco visível, barras com `role=progressbar`, sem rolagem horizontal em 390 px.
**Falhas reais achadas pelos testes e corrigidas:** (1) o erro de senha curta aparecia só como "Dados inválidos."; agora mostra a mensagem por campo (`errorText`); (2) abas com 42 px (abaixo de 44); (3) "Recorde: 0." aparecia sem sentido; (4) um erro 500 ou queda de rede **não** vira "sessão expirada": mostra o erro com "Tentar de novo".
**Testes:** 526 no total (7 novos E2E no Chromium em `tests/e2e-student-start.test.ts`). Mutações de interface: 5/5 detectadas (a da barra de meta só depois de criar o teste de meta ultrapassada). Capturas conferidas por mim (celular e desktop).
**Limitações declaradas:**
- A "Próxima lição" aparece como informação, **sem botão**, porque a tela de lição só nasce na 7.2 (não há botão sem ação).
- Sem menu de navegação ainda (só existe uma tela); ele entra com a trilha (7.1).
- Não há "esqueci minha senha": o backend não tem esse fluxo (pendência de produto, exige e-mail transacional).
- Fontes (Google Fonts) não carregam no sandbox; as capturas usam a fonte de reserva.
- O desenho visual aprovado antes não está no repositório; usei os tokens em uso. Você avalia pelas capturas.

## Fase 7.0b — App do estudante alinhado ao design aprovado
- Tokens, tipografia (Space Grotesk + Inter), ícones e telas (Boas-vindas, Entrar/Criar conta, Objetivo em 2 passos, Hoje) seguem o artefato "STUDIUM Design" (tema Noite).
- `/api/today` passou a devolver `week` (segunda a domingo, `weekOf` em `study/streak.ts`); tela "Hoje" mostra anel da meta, semana, sequência, XP e revisões pendentes só com dados reais.
- Desvios conscientes do mock: onboarding em 2 passos (o mock mostra 3, mas os passos 2/3 não foram desenhados); meta diária em QUESTÕES, não minutos; sem barra de navegação nem botão "Começar sessão" até as rotas existirem (7.1/7.2); "Sair da conta" provisório (vai para o Perfil em 7.4); o anel do cartão "Continuar trilha" não finge progresso.
- Pendência de produto: a tela Ranking do design expõe estudantes individuais — conflita com a regra de privacidade; precisa de decisão (opt-in/apelido) antes de implementar.
- Testes: `tests/e2e-student-start.test.ts` (8 E2E em Chromium), `tests/week.test.ts` (4). Suíte completa: 531/531. Typecheck limpo.

### Decisão de produto (2026-12-21): sem ranking no início
Ranking de estudantes fica fora do MVP (privacidade). Navegação inicial: Hoje, Trilha, Revisar, Perfil. Reavaliar depois com opt-in/apelido.

## Fase 7.1 — Trilha e navegação
- `/trilha`: abas por disciplina, barra "N de M estrelas acesas" (tópicos dominados), mapa em zigue-zague com estados (bloqueado, disponível, em progresso, dominado) e marcador "Você está aqui"; painel do tópico com lições, progresso e motivo do bloqueio (pré-requisito pelo nome). Tudo vem de `/api/trail`.
- Navegação: barra inferior (celular) e menu lateral (≥900px), só com rotas existentes (Hoje, Trilha). Revisar e Perfil entram em 7.3/7.4. Ranking fora do início.
- Sem botão "Continuar lição" até a tela de lição (7.2). O mock tem "Prova em N dias" no cabeçalho da trilha; omitido por ora (dado está em `/api/today`).
- Testes: `tests/e2e-student-trail.test.ts` (3 E2E; expectativas calculadas a partir da API).

## Fase 7.2 — Lição, questões e resultado
- Rotas: `/licao/:id` (apresentação), `/licao/:id/resumo` (texto de apoio do CMS, renderizado como TEXTO: HTML não é interpretado), `/licao/:id/questoes` (cria ou retoma a tentativa aberta) e o resultado ao final. Telas em tela cheia (sem menu), como no design.
- Questões: "Verificar" só habilita com escolha; a correção, o gabarito e a explicação vêm do servidor (nada do gabarito antes de responder); acerto = verde, erro = coral com explicação ("Quase. Veja o porquê"); XP real; aviso quando a questão foi escrita com apoio de IA; tempo de tela enviado como sinal. Sair no meio mantém o progresso e retoma na primeira questão sem resposta.
- Resultado: XP, acertos, aproveitamento, sequência e meta do dia (de `/api/today`), estrelas acesas/tópicos liberados/nível, questões erradas na revisão. Reprovado (<70%) tem tom acolhedor, sem estrela, com "Tentar de novo".
- Pontos de entrada: botão "Começar/Retomar" em Hoje; botão e lista de lições no painel da Trilha.
- Desvios do mock: sem "Refazer esta questão" (o servidor registra uma resposta por questão e o XP é concedido uma vez; refazer falsearia o histórico); sem "~6 minutos" nem "Tempo" (não há dado real; retomadas fariam o cronômetro mentir); sem "Você vai praticar" (não existe esse dado); "Ver o que errei" entra com a Revisão (7.3); resultado não é rota própria (recarregar a página de questões abre nova tentativa).
- Testes: `tests/e2e-student-lesson.test.ts` (5 E2E; gabarito/explicação/XP lidos do banco). Mutação: 4/4 detectadas (marcação do gabarito, Verificar sempre ativo, retomada, estrela em reprovação).

## Fase 7.3 — Revisão
- `/revisar`: fila real de `/api/review` (ordem do servidor: vencimento, estabilidade, id), progresso "N de M", questão com alternativas, "Verificar", correção/explicação/XP do servidor e "Esta questão volta amanhã / em N dias" (intervalo real do agendador). Conclusão mostra acertos e XP; se houver mais pendências que a sessão (20), oferece "Revisar mais". Estado vazio acolhedor.
- Menu: item "Revisar" com badge de pendências (de `/api/today`).
- Desvios do mock: o mock usa cartão com "Mostrar resposta" + autoavaliação (Errei/Quase/Acertei). Nosso agendador aprende com a correção objetiva da questão (múltipla escolha); autoavaliação só faz sentido com os cartões do motor de conteúdo (M-etapas) e entra com eles. Omitidos por falta de dado real: "11 na semana", "Visto há N dias" e as barras "Força da memória" por tópico (seriam números inventados). A estabilidade da questão aparece como "Memória: ~N dias".
- Não testado em E2E: o ramo "Revisar mais" (exige mais de 20 questões vencidas; o seed tem menos).
- Testes: `tests/e2e-student-review.test.ts` (3 E2E; fila, correção, intervalo e XP conferidos no banco). Mutação: 4/4 detectadas.

## Fase 7.4 — Perfil, estatísticas e configurações
- `/perfil`: iniciais, nome, objetivo e dias até a prova, nível/rank/XP e "faltam N XP", sequência, estrelas (tópicos dominados) e questões respondidas (dados reais). Menu ganhou "Perfil".
- `/perfil/estatisticas`: gráfico de questões por dia (semana/mês, dias sem estudo = 0), acertos por área (quem não respondeu mostra "sem dados", nunca 0%), domínio dos tópicos por estado (estimativa conservadora do motor pedagógico).
- `/perfil/configuracoes`: meta diária (5/10/20 min = 6/12/24 questões) e data da prova, fuso horário, trocar senha (erros por campo; senha antiga deixa de valer) e "Sair da conta" (saiu de Hoje).
- API nova: `GET /api/me/activity?days=7|30` (zeros preenchidos no dia do aluno; totais de sempre). 5 testes (`tests/activity.test.ts`), incluindo fuso e janela.
- Correção: `/api/me/goal` (GET/PUT) ignorava o relógio injetado e usava a hora do sistema ("prova em N dias" divergia de `/api/today`). Agora usa `deps.clock()`.
- Correção visual (achada na captura de tela): barras de progresso dentro de cartões/colunas colapsavam para altura 0 (inclusive na Trilha, da 7.1). Corrigido.
- Desvios do mock: sem "Conquistas" (não existe sistema de conquistas; não vou inventar), sem "Minutos por dia" (não medimos tempo; o gráfico é de questões), sem "No ritmo atual você cobre a matriz inteira" (seria previsão inventada; no lugar, domínio real por estado), sem aba "Total" (os totais de sempre estão no Perfil).
- Pendências de produto/legal (precisam de decisão): excluir conta e exportar dados (LGPD) não existem; "Esqueci minha senha" depende de e-mail transacional.
- Testes: `tests/e2e-student-profile.test.ts` (5 E2E). Mutação: 5/5 detectadas.

## Fase 7.5 — Plano e nota sobre IA (sandbox)
- `/perfil/plano`: plano atual e estado da assinatura (renova em / pagamento falhou / cancelada com acesso até, datas no fuso do aluno), Plus com benefícios e preços vindos do servidor, cancelamento com confirmação. Assinar só aparece se o servidor disser `salesOpen`; em sandbox o botão é "Testar plano…" e avisa que nada é cobrado.
- **Trava de venda** (`salesAllowed` em `billing/plans.ts`): com provedor real, `POST /api/billing/checkout` responde 409 `sales_not_open` enquanto `PLANS_ARE_PROVISIONAL` for true OU algum recurso do Plus não estiver em `AVAILABLE_FEATURES` (hoje vazio: simulados, tutor com IA e estatísticas avançadas NÃO existem; a tela os marca "em desenvolvimento").
- `/perfil/sobre-ia`: nota pública sobre IA. **Texto em rascunho**, redação final pendente do responsável. O aviso curto nas questões ("Questão escrita com apoio de IA e revisada por pessoas", desde a 7.2) também depende dessa aprovação.
- Sem mock no design para estas duas telas: feitas com os componentes existentes.
- Pendências: preços, divisão gratuito × pago, reembolso/arrependimento, CNPJ, provedor real, validação jurídica.
- Testes: `tests/billing-sales.test.ts` (3) e `tests/e2e-student-plan.test.ts` (4 E2E). Mutação: 6/6 detectadas (1 só depois de reforçar o teste).

## Fase 7.6 — Acessibilidade e jornada completa (fecha a Fase 7)
- **Auditoria axe-core** (WCAG 2.x A/AA + boas práticas) em 17 estados de tela, celular e desktop: 0 violações. Antes: contraste insuficiente em Hoje (texto do cartão violeta) e Trilha (lição bloqueada). `axe-core` é devDependency, só nos testes.
- **Teclado e leitor de tela** (`src/web/app/a11y.tsx`): título da aba por rota; foco vai ao conteúdo ao trocar de tela, ao enunciado ao trocar de questão, ao resultado e à conclusão da revisão; "Pular para o conteúdo"; abas com setas/Home/End; tela nova começa no topo; `prefers-reduced-motion` respeitado; borda dos campos com 3:1.
- **Tela estreita (320 px)**: Hoje estourava para 359 px (semana não encolhia). Corrigido; em celulares o botão da próxima lição passou para baixo do título.
- **Funcional**: o cartão "questões prontas para revisar" em Hoje ganhou o botão "Revisar" (não levava a lugar nenhum desde a 7.3).
- **Jornada E2E só com teclado** (`tests/e2e-student-a11y.test.ts`): cadastro → objetivo → lição com 1 erro → resultado → dia seguinte → revisão da mesma questão → sequência 2; estado final conferido no banco.
- Mutação: 6 de 7 detectadas (1 só após reforçar o teste); a 7ª ("semana não encolhe", com espaçamento já reduzido) não causa rolagem lateral, o defeito original era detectado.
- **Não verificado**: leitor de tela real (NVDA/VoiceOver/TalkBack), aparelhos físicos, Safari/Firefox, e as fontes do Google (bloqueadas no sandbox). O painel administrativo não foi auditado nesta etapa.

## Conta e privacidade — exportar dados e excluir conta (LGPD, pré-lançamento)
- `GET /api/me/export` (10/h): JSON com tudo o que é ligado à pessoa; sem hash de senha nem token. Botão "Baixar meus dados" em Configurações.
- `POST /api/me/delete-account` (senha obrigatória, 5 tentativas/15 min): apaga a pessoa e tudo ligado a ela na hora. Tela `/perfil/excluir-conta`.
- **Assinatura**: cancela no provedor ANTES; se o cancelamento falhar, a conta não é excluída (evita cobrar quem não tem mais conta). O registro da assinatura fica sem `user_id`; pagamento que chegue depois vira `needs_manual_review`.
- **Equipe** não se autoexclui (autoria/auditoria): um administrador desativa a conta. A auditoria nunca guarda nome/e-mail, só o número da conta.
- **Backups**: restaurar reaplica as exclusões posteriores (`account_deletions`: id + datas, sem nome/e-mail). Se o banco atual estiver ilegível, o script avisa que não sabe quais eram. Backups antigos ainda contêm os dados até a rotação (14 mais recentes); as cópias `.before-restore` precisam ser apagadas à mão.
- `PRAGMA secure_delete = ON`: o conteúdo apagado é zerado no arquivo.
- Migração `0016_account_deletion`. Testes: `tests/account.test.ts` (10) e `tests/e2e-student-account.test.ts` (2). O teste varre o esquema: tabela nova com dados da pessoa e fora da exportação/exclusão faz a suíte falhar. Mutação: 8/8 de regra + 14/14 consultas da exportação (o vazamento entre pessoas só foi coberto após reforço).
- **Pendente (não é código)**: política de privacidade e termos, encarregado/contato para pedidos de titulares, prazo legal de retenção dos pagamentos, idade mínima/consentimento dos responsáveis (público do ENEM inclui menores). Exigem validação jurídica.

## Prioridade (decisão do usuário, 2026-12-21)
Conteúdo (motor M1–M7 e suporte a PDF) fica por ÚLTIMO. Antes: funcionamento, design e animação.

## Fase 8.0 — Movimento e estados visuais
- **Movimento** conforme o design "Progressão, movimento e navegação": entre telas (220 ms; aprofundar desliza para a frente, voltar para trás, abas só esmaecem), resposta (seleção 120 ms, check desenhado, tremor de 2 px só no erro, painel sobe, XP flutua), barras e anéis (500 ms), estrela que acende com 12 brilhos ao dominar um tópico, chama que pulsa com a meta cumprida. Só CSS, sem biblioteca. Com "movimento reduzido": apenas esmaecer de 120 ms.
- **Estados com dado real**: anel do tópico proporcional às lições (Trilha e Hoje); estrela **esmaecendo** (`fading` em `/api/trail`: tópico dominado com revisão vencida) com atalho "Revisar agora"; **sequência em risco** depois das 20h no fuso do aluno; ícones das 5 patentes.
- **Hoje no desktop**: duas colunas, mapa por área e dias para a prova no menu lateral.
- **Fontes próprias** (Inter e Space Grotesk, OFL, `src/web/fonts`): nenhum pedido a terceiros; CSP sem domínios do Google. As capturas agora usam a tipografia real.
- Desvios do mock: o risco fala em "1 questão" (é o que mantém a sequência aqui), não em minutos; a estrela disponível pulsa ~5 s, não para sempre (WCAG 2.2.2); "+XP" fica visível 800 ms (400 ms não dava para ler).
- **Pendente de decisão**: "Folga" (protege um dia perdido, ganha-se a cada 7 dias de sequência).
- Ainda não feito do design: tela "Disciplina".
- Testes: `tests/e2e-student-motion.test.ts` (6 E2E). Mutação 7/7. Os testes de largura medem o conteúdo de `main`, porque `#root` corta o deslize.

## Fase 8.1 — Folga, Disciplina, app instalável, entrega e desktop
- **Folga** (decisão do usuário): a cada 7 dias estudados na sequência ganha-se 1; máximo 2; uso automático; o dia coberto mantém a sequência, mas não soma nem conta como estudado; buraco maior que o saldo encerra a sequência e zera as folgas. Calculada do histórico em `computeStreak` (sem tabela de saldo). Hoje mostra saldo, dia protegido na semana, aviso quando uma foi usada; com folga, o aviso das 20h não é de risco.
- **Disciplina** (`/disciplina/:slug`, link na Trilha): lições, questões, acertos, ponto de atenção (só se o motor classificar "frágil") e tópicos. Sem "Nível" por disciplina: não existe no sistema. Do design aprovado resta só o Ranking (fora por decisão).
- **App instalável** (PWA): manifesto, ícones (`scripts/make-icons.mjs`), convite em Configurações quando o navegador oferece, instrução no iPhone. O service worker guarda APENAS a página "sem internet" (nada do app nem do aluno). Faixa de aviso quando a rede cai.
- **Entrega**: `no-cache` + ETag para arquivos sem hash (antes `max-age=3600` podia misturar versões após atualização), `chunks/` imutável, gzip pré-gerado (carga do aluno ~270 KB → ~81 KB de JS).
- **Desktop**: páginas de leitura com até 720 px; lição e questão sem vão vazio até o botão.
- Testes: `tests/static.test.ts` (4), `tests/e2e-student-more.test.ts` (4), folga em `tests/schedule.test.ts` (5 + simulação de 800 históricos). Mutação 9/9.
- **Não verificado**: instalação em Android/iPhone reais (exige HTTPS em um endereço público).

## Fase 8.2 — Essenciais
- **Aula formatada**: o aluno via o Markdown cru do CMS (`**`, `$$`, tabelas). Agora usa o mesmo renderizador seguro do painel (`shared/Markdown`), baixado só ao abrir uma aula. **Pendente**: enunciado/alternativas/explicação de questão continuam texto puro (no painel também); fórmulas em questões entram com a etapa de conteúdo.
- **Sessão encerrada no uso**: qualquer 401 fora do login leva ao login com aviso e volta à mesma tela (`SESSION_LOST`). O painel também volta ao login.
- **Tela que quebra** (`shared/ErrorBoundary`) e falha ao baixar o app: mensagem com saída, em vez de página em branco.
- **Ver o que errei** no resultado: `GET /api/attempts/:id/mistakes` (só tentativa concluída e própria).
- **Reportar problema** na questão (migração `0017_question_reports`): só quem respondeu; 1 aviso aberto por pessoa/questão; 20/dia. Painel "Avisos dos alunos" (`content:read`; encerrar exige `content:draft`), sem identificar quem avisou; encerra só até o último aviso visto (`upTo`). Incluído na exportação e na exclusão de conta.
- **Conta**: mudar o nome; mostrar/ocultar senha.
- Testes: `tests/feedback.test.ts` (4) e `tests/e2e-student-essentials.test.ts` (5, com axe). Mutação 7/7 (uma oitava apontou código redundante, removido).

## Fase 8.3 — Questões com fórmulas, tabelas e imagem
- Enunciado, alternativas e explicação aceitam Markdown e fórmulas (`$x^2$`), exibidos pelo renderizador seguro (alternativas sem blocos nem links). Texto comum não baixa o renderizador (`hasMarkup`; "R$" não é fórmula).
- Uma imagem por questão (migração `0018_question_media`), no lugar da linha `[imagem]` ou depois do texto; texto alternativo obrigatório; ampliação em tela cheia; falha de carga mostra a descrição. O aluno só acessa a imagem enquanto a questão estiver publicada.
- Editor com envio de imagem e "Ver como o aluno vê"; revisão mostra a questão formatada. `questionViews` é o único lugar que monta questão para o aluno (lição, revisão, simulado), sem gabarito.
- **Limites**: alternativa não tem imagem; importação CSV não traz imagem; geração por IA não usa imagem.
- 4 ou 5 alternativas: decidido e feito na Fase 8.5.

## Fase 8.4 — Simulados do estudante
- `/simulados` (5º item do menu) e `/simulados/:tentativa`. Migração `0019_exam_attempts` (`exam_attempts`, `exam_answers`; `answer_events` aceita `exam`).
- **Prazo do servidor** (5 s de folga para a rede); prova vencida fecha no primeiro acesso com a data do prazo. Tela mede o tempo pelo relógio monotônico e reconfere ao voltar a ficar visível.
- Questões congeladas no início; despublicada no meio = anulada. Nenhum sinal de certo/errado antes do fim. Pode mudar, apagar e marcar para rever.
- Respostas salvas uma a uma; sem rede ficam na fila e a entrega manual é bloqueada enquanto houver pendência.
- No fim: XP (só na primeira vez que acerta a questão), revisão, domínio, meta e sequência. Em branco não vira evidência. Resultado é contagem simples, com aviso de que não é a nota do ENEM (TRI).
- Só aparece simulado publicado cujas questões são todas do objetivo da pessoa. **Plano**: exige Plus quando é possível assinar; com vendas fechadas, livre. `AVAILABLE_FEATURES = ['exams']`.
- Exportação/exclusão de conta e "Reportar problema" incluem simulados.
- Testes: `question-text` (4), `e2e-question-rich` (2), `exam-student` (9), `e2e-student-exam` (3). Mutação dos simulados 10/11 (a 11ª é uma trava redundante contra entrega dupla).
- **Fora desta etapa**: redação, seções por dia de prova, TRI, comparação com outros alunos.

## Fase 8.5 — 5 alternativas e revisão do painel
- **4 ou 5 alternativas** por questão (editor, importação com `option_e` opcional, exportação, lição, revisão, simulado). Planilhas antigas, sem a coluna E, continuam valendo.
- **Chute por resposta**: migração `0020_option_count` guarda em `answer_events` e `srs_observations` quantas alternativas havia (histórico = 4). Domínio desconta a média dos pisos (25% com 4, 20% com 5); a personalização da revisão faz o mesmo por observação. `PEDAGOGY_VERSION = v2-heuristica`; com questões só de 4, nenhum número muda.
- Tirar a E de uma questão publicada preserva o passado; quem a tinha marcado vê "(alternativa removida)". A IA continua instruída a gerar 4.
- **Bug corrigido**: os filtros de "Revisões" e "Conteúdo publicado" mudavam o endereço, mas não a lista (`useLocationSearch`).
- **Painel**: menu em grupos; no celular, botão "Menu" (antes o menu tomava ~40% da tela); tabelas viram cartões no celular (`Table`), 7 telas deixaram de rolar para o lado; início mostra primeiro o que precisa de alguém (avisos de alunos, revisão, publicação, devolvidos); auditoria em português; título por tela, "pular para o conteúdo", foco no conteúdo ao navegar.
- **Trabalho não salvo**: os 3 editores avisam ao sair por link, Cancelar, recarregar ou fechar. **Limite**: o botão Voltar do navegador dentro do painel não avisa.
- Testes: `five-options` (8), `e2e-admin-a11y` (8: axe em 16 telas × 3 larguras), `admin-labels` (1), `reports` (+1).
- **Não verificado**: leitor de tela real, Safari e Firefox.

## Fase 9.0 — Preparação para hospedagem
- **Segurança**: limites de cadastro e login usavam o IP do socket; atrás de um proxy todos dividiriam o mesmo limite. `STUDIUM_CLIENT_IP_HEADER` diz em que cabeçalho a hospedagem informa o IP real; vazio, o cabeçalho é ignorado. Em lista vale o último valor.
- HSTS quando `STUDIUM_SECURE_COOKIES=1`. `.gitignore` agora cobre `data/` inteira (os backups, com dados pessoais, escapavam) e `.env*`. `package-lock.json` criado: instalações repetíveis.
- Medido aqui: ~107 MB de memória após 2.000 pedidos da página inicial.
- **PENDENTE**: escolha da hospedagem (custo), receita de publicação, cópia dos backups fora do servidor.
- Testes: `tests/proxy.test.ts` (3).
- **Dependências**: `npm audit` apontava falhas em dompurify, markdown-it, katex e zod. Atualizadas (dompurify 3.5, markdown-it 14.3, katex 0.19, zod 4.6): 0 vulnerabilidades conhecidas em 21/12/2026. O ambiente usava bibliotecas por atalho de outra pasta, em versões diferentes das declaradas; agora a instalação é própria e reproduzível (`npm ci`).
- Pico de memória com 20 logins simultâneos: ~156 MB (senha com scrypt). 256 MB roda com pouca folga; 512 MB é o confortável.

## Fase 9.1 — Varredura de todos os botões e links
- `tests/e2e-crawl.test.ts`: abre cada tela (visitante, estudante no celular e no computador, estados internos da lição/revisão/simulado, painel como editor, revisor e superadmin), clica em cada controle e exige efeito, sem erro e sem tela inexistente. 387 cliques, nenhum controle morto. Provada com dois defeitos plantados. Leva ~6 min.
- Atalhos do ícone instalado ("Revisar" e "Trilha") abrem as telas certas.
- Limites: itens repetidos em listas são clicados 2 vezes; botões que começam desativados são cobertos pelos testes de cada tela; só Chromium.

## Fase 9.2 — Conferência das animações
- Teste novo em `e2e-student-motion`: registra `animationstart`/`animationend` no uso real e exige que as 14 animações do CSS rodem e terminem; mede o intervalo entre quadros com CPU 4× mais lenta (p95 de 17 ms, ~60 quadros/s). Mede a página, não a placa gráfica: falta conferir em celular físico.
- **Corrigido**: o pulso de "Você está aqui" só aparecia antes da 1ª lição do tópico; agora também no meio dele, fora do anel de progresso.

## Fase 9.3 — Fluidez, unidades e plano de matérias
- **Estrutura**: área → matéria → unidade → tópico (migração `0021_areas_and_units`). "Linguagens" era tratada como matéria e virou "Português" (mesmo id). Plano do ENEM em `content/curriculum.ts`: 5 áreas, 15 matérias, 54 unidades, 197 tópicos; `organizeContent` grava de forma idempotente, sem tocar em lições. Tópico sem lição não aparece para o aluno.
- **Corrigido**: conteúdo novo antes de um tópico já começado o trancaria de volta.
- **Trilha** por unidades que abrem e fecham; no celular, o cartão da lição aparece logo abaixo do tópico tocado. Tela nova **Matérias** (`/materias`).
- **Fluidez**: `useData` guarda leituras em memória (esvaziada a cada gravação); blocos entram em sequência, também quando os dados chegam depois; barras animam com `transform`; marcador do menu desliza; esqueleto no lugar de "Carregando".
- Decisões do usuário no plano (25/12): etapas aprovadas; aluno escolherá Inglês **ou** Espanhol no cadastro (fazer quando houver conteúdo); Redação sem correção de textos no início. Em aberto: quem revisa cada matéria.
- O trabalho de 23/12 se perdeu com a troca do ambiente e foi refeito a partir do zip de 22/12.

## Fases B e H — Conhecimento, trilhas e registro único (26/12/2026) ✅
- **Autorização** do usuário em 26/12, com condições (árvore com `parent_id`/`node_type`, sem níveis fixos; reversão; nada apagado).
- **B**: árvore curricular livre, histórico por elemento, relações com confirmação por outra pessoa, trilhas só com referências, lição opcional, vários pré-requisitos. API em `/api/admin/curriculum` e `/api/admin/paths`. **Sem tela ainda** (fase D).
- **H**: `attempts` + `answers` no lugar de seis tabelas. Oito formatos de resposta aceitos no registro; **só múltipla escolha tem atividade e tela**.
- **Para o aluno**: "dominado" virou "concluído" onde era só conclusão. Exportação de dados passou ao formato v2 (respostas numa lista só).
- **Migração provada** contra o código anterior (ver `docs/migracao-0022-0023.md`) e volta ensaiada.
- **Dívidas**: apagar `legacy_*` depois de uma semana de uso; nome interno `mastered`; na LIÇÃO, questão editada entre abrir a tela e responder é corrigida pela versão nova (fase F; na prova já foi resolvido); uma questão ainda pertence a uma lição (reuso em várias lições: fase G).
- **Decidido e ainda não feito**: tirar a tela "Gerar com IA" (vai com o painel, fase D). A IA segue desligada.

### Complemento de 26/12 (sexta instrução)
- **Defeito corrigido**: editar uma questão mudava o resultado antigo do aluno (texto, alternativa marcada, gabarito). Lição, revisão, simulado e exportação agora usam a versão respondida. A prova em andamento segue a versão com que começou.
- **Defeito corrigido**: reorganizar uma trilha apagava a versão com que cada lição entrou.
- Novo: conteúdo em vários assuntos (domínio só no principal), metadados do elemento, ancestrais e descendentes na API, política de versão explícita.
- Testes: `past-answers` (4) e mais 3 em `curriculum-tree`.

## 26/12/2026: motor de reconhecimento de materiais (7ª instrução, seções 1 a 12 e início da 13)

Entregue: PDF, DOCX, TXT, MD, CSV e JSON; estados com retomada; questões, gabaritos e estrutura; dicionário e regras; duplicidades; revisão em três painéis; envio ao CMS como rascunho.
Verificação: 617 testes gerais, 94 no navegador, varredura de botões 8/8, 27 sabotagens (26 percebidas; a restante é uma segunda trava redundante), servidor real com banco antigo, prova de 180 questões e queda no meio.
Defeitos achados e corrigidos no caminho: alternativa no topo da página confundida com cabeçalho; exclusão ignorada dentro de termo maior; página do PDF em branco no celular.
Pendente: texto da seção 13 em diante, conferência do dicionário, material real para calibrar, cadastro de objetivos.

## 26/12/2026: validação integral do motor (8ª instrução). PENDENTE do critério 1 (PDF real autorizado)

Entregue: 22 documentos de teste com resultado esperado, quatro medidas separadas, regressão com referência, versões de processamento, histórico com antes e depois, observações, impacto de mudanças, barreira para regra prejudicial, releitura do arquivo preservando correções, fluxo integral pela interface.
Corrigido: ligadura "fi" apagada em PDF de LaTeX, colunas próximas coladas, fração e raiz, alternativas lado a lado, tabela sem bordas, numeração em sequência, gabarito errado com questões grudadas, item preso quando o rascunho é descartado, assunto arquivado sem aviso, sugestão com palavras soltas.
Verificação: 630 testes gerais, 95 no navegador, varredura 8/8, 16 sabotagens percebidas. Detalhes em `docs/validacao.md`.

## 27/12/2026: pacotes educacionais (SCPS, seções 1 a 7; o texto recebido termina na seção 7)

Entregue: formato 1.0 com especificação, 30 esquemas e exemplo; guia para IA com o catálogo de assuntos; telas Pacotes; validação, prévia, ligação de assuntos, importação seletiva, atualização sem duplicar, lote até a publicação; `package:check` e `package:build`.
Corrigido no caminho: ZIP que mente sobre o tamanho podia encher a memória; revisor não chegava ao pacote pelo menu; aprovação em lote valeria para rascunho editado depois da importação.
Verificação: 676 testes gerais, 97 no navegador, varredura 8/8, 15 sabotagens (14 percebidas; a restante é uma permissão conferida duas vezes), servidor real atualizando banco da versão anterior.
Dívidas: importar atividades, avaliações, trilhas e pré-requisitos (fases D e F); exportar pacote a partir do STUDIUM; questão com 2 ou 3 alternativas (decisão do dono).

## 27/12/2026: pacotes completos e aulas interativas (formato 1.1)

Entregue: oito tipos de questão no app e no painel, atividades, avaliações, trilhas aplicáveis e reversíveis, objetivo novo a partir de pacote, áudio, seis cenas de animação com desafios, narração gravada ou por voz do aparelho.
Corrigido no caminho: `PdfPages` acusava erro ao sair da tela com a página carregando.
Verificação: 707 testes gerais, 99 no navegador, varredura 8/8, 15 sabotagens (três escaparam, ganharam teste e passaram a ser percebidas), banco da versão anterior com pacote já importado atualizado sem perda.
Limites: editor de animação é texto JSON com prévia; exportação em CSV não leva o gabarito dos novos tipos; vídeo só por link; voz depende do aparelho e não foi ouvida em aparelho real; áudio aumenta o banco e os backups.
Dívidas: exportar pacote a partir do STUDIUM; questão com 2 ou 3 alternativas (decisão do dono).

## 29/12/2026: falhas intermitentes que o GitHub revelou

- **Defeito no servidor:** arquivo do site que crescia durante o envio mandava bytes além do `Content-Length` e corrompia a resposta seguinte da conexão. Agora só sai o tamanho anunciado, e arquivo que some no meio encerra a conexão em vez de derrubar o servidor.
- **Teste apressado:** no painel pelo celular, o teste olhava o menu antes de ele fechar. Agora espera.

## 30/12/2026: auditoria e plano priorizado (Issue #5, entrega só de documentação)

Entregue: `docs/auditoria.md` com estado de cada frente (verificado × documentado × sem evidência × bloqueio), plano em 12 PRs pequenos e o próximo passo (testes de preservação de progresso na atualização de pacotes).
Verificação executada: `npm ci`, `npm run typecheck`, `npx playwright install chromium`, `npm run build:web` ok; `npm test` com 815 aprovados, 0 falhas, `skipped 0` (≈ 498 s). `npm run package:check` sem argumento só mostra o uso.
Não feito: nenhum código, esquema, migração ou dependência alterado; telas não conferidas à mão; Safari/iOS não verificável no ambiente.
Histórico: o checkout era raso; após `git fetch --unshallow origin main` os três commits rotulados estão na `main` (`8c15c22` → `835b54f` → `3413634`, linear; hashes completos em `docs/auditoria.md` §2). Quarto marco não identificado por nome; nenhuma tag, commit substituto ou alteração de histórico foi feito.

## 30/12/2026: testes de preservação do progresso ao atualizar pacotes (Issue #9)

Entregue: `tests/packages-progress.test.ts` (6 testes de integração, só testes, nenhuma mudança de produção). Cenários: atualizar questão e aula já respondidas; tentativas, respostas, XP, calendário de revisão e progresso da lição idênticos antes e depois; ids de aula, questão e item do pacote estáveis; resposta antiga mantém a versão respondida e a nova usa a atual; reenvio do mesmo conteúdo, mesmo arquivo (409) e atualizações em sequência sem duplicar; proposta não publicada ou descartada não mexe no histórico.
Resultado: nenhum defeito de produção encontrado, então nenhuma Issue de correção foi aberta. Verificação: typecheck ok; `npm test` com 821 testes, 0 falhas, 0 pulados.
Limite: não cobre exclusão de conteúdo que saiu do pacote com histórico (já há teste de que continua no ar) nem rollback, que ainda não existe.

## 30/12/2026: prévia de pacote mostra o que mudou (diff legível)

Entregue: cada item da prévia de atualização de pacote traz `changes`, calculado no servidor (`diffDraft` em `plan.ts`), só leitura e sem IA. Lista os campos e blocos que mudaram entre o que está no STUDIUM e o pacote (título, descrição, XP, texto de cada bloco, enunciado, explicação, alternativas, dificuldade, fonte, ano, gabarito, formato de resposta, duração da prova). Só vai o nome do campo, nunca o valor: gabarito e respostas aparecem apenas como "mudou". Item novo não tem comparação (`null`); a tela mostra "O que mudou" nos itens com comparação, ou "Nenhuma diferença nos campos comparados" quando a lista vem vazia. Importação seletiva, banco, schema e formato do pacote não mudaram.
Verificação: `npm run typecheck`, `npm run build:web` e `npm test` (816 testes, 0 falhas, 0 pulados), com teste novo em `tests/packages-api.test.ts` (novo, igual e atualizado, sem vazar valores, sem criar nada).
Limites: imagem, áudio, animação e questões ligadas (ids no STUDIUM, identificadores no pacote) não entram no diff; a tela nova não foi conferida no navegador nem em largura de celular. `docs/auditoria.md` (citado na Issue) não existe no repositório, então o plano da §5 não pôde ser lido.

## 30/12/2026: aviso de versão global mais antiga claro e testado (Issue #14)
Auditado `buildPlan` → `plan.warnings`/`lastVersion` → API (upload e detalhe) → `PackageDetail` (Banner). O aviso agora diz a versão instalada e a recebida e explica que a versão do pacote não substitui a comparação por `content_version` de cada item, que continua decidindo `older`/`same_version`/`update`. Não bloqueia a importação. Só mudou o texto em `plan.ts` e um teste novo em `packages-api.test.ts` (pacote mais antigo, igual, mais novo, item com versão maior dentro de pacote global menor). Sem mudança de banco, migração, formato `.studium`, workflows ou segurança. Não testado: tela em largura de celular (nenhum E2E cobre o aviso; ele usa o Banner existente).

## 30/12/2026: aviso das seis etapas da aula na prévia de pacote (Issue #16)

Conferido no código: o formato (`schema.ts`) tem aula com `blocks` livres; não existe campo de etapa e nenhuma validação das seis etapas. As etapas só estavam em `docs/VISAO_E_ROADMAP.md` §5.
Entregue: `packages/stages.ts` (função pura) e um aviso `lesson_stages` por aula em `checkPackage`, que aparece na prévia como qualquer aviso. As etapas são lidas só pelos tipos dos blocos (intro: texto no começo; explicação: blocos de conteúdo; demonstração: `example`; prática: `question_reference`/`activity_reference` ou atividade/questão com `lesson_id` no pacote; desafio: `assessment_reference` ou questão `advanced` ligada; consolidação: fecho em texto/lista/destaque). Etapa ausente é orientação, não regra: pode ser opcional ou espalhada. Bloco desconhecido não entra em etapa e é contado no aviso.
Não mudou: formato, esquemas, banco, migração, importação, hash, progresso. Aula inválida não recebe o aviso.
Verificação: `tests/packages-stages.test.ts` (8 testes: completa, parcial, legada, bloco desconhecido, aviso não bloqueia nem altera conteúdo/hash/rascunho, aula inválida).
Ajuste em testes existentes: os que exigiam "nenhum problema" no exemplo e na aula de teste agora ignoram só o código `lesson_stages` (`packages-format`, `packages-api`), porque esses pacotes têm aula curta.
Limites: heurística por tipo de bloco, não por intenção pedagógica; não distingue prática guiada de desafio dentro de uma atividade; sem etapa explícita no formato (mudar isso exige decisão do dono); tela não alterada (usa a lista de avisos que já existe) e não conferida no navegador.

## 31/12/2026: auditoria da dificuldade (Issue #20)
Seguido o campo `difficulty` do CMS ao banco, pacote, CSV, IA, aluno, revisão, domínio e relatórios. Resultado em `docs/dificuldade.md` (matriz e lacunas): é rótulo autoral, sem adaptação automática nem progressão; só afeta o ganho de estabilidade da revisão e uma regra de consolidação.
Entregue: o documento e `tests/difficulty-flow.test.ts` (4 testes). Nenhum código de produção, banco, formato ou algoritmo alterado.

## 31/12/2026: auditoria dos formatos de questão (Issue #18)
Matriz formato × autoria × pacote × resposta × correção × lição/revisão/simulado em `docs/questoes-formatos.md`. Nove formatos de questão com tela (`flashcard` só no registro).
Defeito encontrado e corrigido: questão já agendada que virava discursiva continuava na fila de revisão e responder dava 500; agora fica fora da fila/contagem e a resposta devolve 404 (`review/service.ts`, teste em `tests/review.test.ts`). Testes novos de casos-limite em `tests/interactions.test.ts`.
Bloqueios documentados, sem mudar: discursiva sem correção automática; texto só com espaços aceito pelo servidor; simulado antigo com discursiva conta como errada. Sem mudança de banco, migração, formato `.studium`, XP, workflows ou segurança.


## 31/12/2026: auditoria de domínio, evidências e amostra mínima (Issue #22)
Matriz de evidências, estados reais e lacunas em `docs/dominio.md`. O modelo tem 4 estados; "sem dados" e "amostra insuficiente" são um só (`sem_evidencia`). Limiares são heurísticas sem calibração; nenhum foi alterado.
Defeito corrigido: nas telas Disciplina e Estatísticas, "X de Y respostas corretas" misturava Y com repetições e X sem elas; agora usa `answers − repeatsIgnored`. Testes novos em `tests/mastery.test.ts`. Sem mudança de banco, API, algoritmo, XP, formato ou segurança.
Verificação: typecheck, build:web e npm test (841 testes, 0 falhas, 0 pulados). Telas não conferidas no navegador.
Pendente de decisão do dono: separar visualmente "sem dados" de "amostra insuficiente".

## 31/12/2026: auditoria da revisão espaçada (Issue #23)
Fórmulas, matriz de fluxos (lição, revisão, simulado, atividade, discursiva), casos extremos, limites do que as métricas sustentam e propostas em `docs/revisao-espacada.md`. Retenção exibida é previsão do modelo, não medida.
Entregue: o documento e `tests/review-audit.test.ts` (13 testes). Verificação: typecheck, build:web e npm test (854 testes, 0 falhas, 0 pulados; uma execução intermediária teve 1 falha no E2E de teclado, que passou isolada e na repetição: provável instabilidade, não investigada a fundo). Telas não alteradas. Nenhum defeito isolado de regra inequívoca encontrado; nenhum código de produção, banco, parâmetro ou formato alterado. Propostas de regra ficam para decisão do dono.

## 31/12/2026: auditoria de pré-requisitos, próxima atividade e explicabilidade (Issue #24)
Mapa do fluxo, casos limite, lacunas e propostas priorizadas em `docs/recomendacoes.md`. Conclusão: não há recomendação adaptativa; `pickNext` é ordem fixa da trilha (tópico iniciado primeiro, senão o primeiro liberado). Revisão pendente e domínio não entram; o aluno vê onde ir, não o porquê. Círculo e referência quebrada são barrados ao salvar a trilha e por gatilho no banco.
Entregue: o documento e `tests/recommendation-flow.test.ts` (11 testes). Nenhum código de produção, banco, formato, limiar ou algoritmo alterado; nenhum defeito inequívoco encontrado.
Pendente de decisão do dono: mostrar o motivo da sugestão na tela; usar revisão vencida ou domínio na sugestão e nos pré-requisitos.
Não conferido: telas no navegador (nenhuma tela alterada).

## 31/12/2026: diff de pacote cobre mídia, atividades e listas (Issue #26)
Entregue: `diffDraft` (`src/server/modules/packages/plan.ts`) passou a comparar o que a entrega #12 deixou de fora. Só nomes, nunca valores; lista limitada a 12 linhas ("… e mais N mudanças").

| Item | Antes | Agora |
|---|---|---|
| Aula/atividade: texto de bloco, título, descrição, XP | sim | sim |
| Bloco de imagem (arquivo, alt, legenda) | só tipo e legenda | arquivo trocado, alt mudou, legenda mudou |
| Bloco de áudio (título, gravação) e animação (roteiro) | não | sim |
| Imagem da questão | não | adicionada, removida, trocada, alt |
| Alternativas | só "mudou o texto" | quantidade (4 → 5) e texto |
| Origem, formato de resposta | não / junto | origem; formato separado do conteúdo |
| Atividade: questões e aula de origem | não | quantidade, adicionadas, removidas, ordem; aula de origem |
| Avaliação: lista de questões | não | idem |

Como: no STUDIUM a mídia e as questões ligadas são números; no pacote, caminhos e identificadores. Por isso essas partes são comparadas com o rascunho que o pacote trouxe na última importação, refeito do arquivo guardado em `package_imports.checked` com os mesmos conversores. Sem esse rascunho, o diff diz "não foi possível comparar" em vez de omitir. O diff continua só informativo: não muda estado, importação, banco, formato ou histórico do aluno.
Testes: `tests/packages-diff.test.ts` (8, por tipo, inalterado, determinismo, limite) e 1 teste de API com imagem em `tests/packages-api.test.ts`.
Limites: se alguém editou a mídia no STUDIUM depois da importação, a comparação é entre pacotes, não com a edição (o estado `edited` já sinaliza). Referências curriculares da questão (`referenceIds`) e banco não existem no rascunho e não entram. Tela de prévia não alterada (a lista de textos já era exibida); não conferida no navegador.

## 31/12/2026: validação do fluxo real build/check de um .studium (Issue #28)
Entregue: `tests/packages-cli.test.ts` (8 testes) executa a CLI de verdade (`scripts/package.ts`) sobre o exemplo versionado `docs/pacote/exemplo/`.
Cobre: `package:build` do exemplo, `package:check` com exit 0 ("16 conteúdos, 0 com erro. Pacote válido."), build determinístico (mesmos bytes), e o conteúdo do pacote: 2 aulas, 11 questões (single_choice, multiple_select, true_false, numeric, fill_blank, ordering, matching, essay), 1 atividade, 1 avaliação, 1 trilha, blocos de imagem, áudio, animação, referência de atividade e de questão. Erros: JSON quebrado (arquivo apontado, sem despejar o conteúdo), manifest ausente, arquivo alterado após a lista de conferência, questão inválida (exit 1, item marcado), arquivo que não é ZIP, arquivo/pasta inexistente, uso sem argumentos (exit 2).
Não cobre: importação no banco (já em `packages-api.test.ts`), vídeo, conteúdo de áudio real, pacotes grandes, pacote 1.0 antigo na CLI. O exemplo gera 2 avisos de etapas da aula (`lesson_stages`), só orientação.
Correção na CLI: `build` com pasta inexistente ou que não é pasta despejava a pilha do Node; agora imprime `ERRO …`, sai com 1 e não grava arquivo. Nada mais mudou (sem banco, formato, importação, dependências ou workflows).
Verificação: typecheck, build:web e npm test (882 testes, 882 aprovados, 0 falhas, 0 pulados). Telas não alteradas.

## 01/01/2027: independência do teste de cobertura da CLI de pacotes (Issue #29)
O teste "o pacote construído cobre aulas…" de `tests/packages-cli.test.ts` lia `a.studium`, criado só pelo teste anterior. Agora ele constrói o próprio `cobertura.studium` dentro do caso e passa isolado, sem depender de ordem. Só o teste mudou (CLI, formato, banco, importação e dependências intactos).

## 01/01/2027: auditoria de flashcards (Issue #32)
`docs/flashcards.md`: flashcard existe só como formato no registro de respostas (`recall` + linha em `answer_formats`); sem autoria, pacote, tela, rota ou tabela. Resposta sem correção não agenda revisão, não vira evidência nem XP. `tests/flashcards-audit.test.ts` (4 testes) fixa isso. Proposta de fluxo mínimo documentada para decisão. Nenhum código de produção, banco, formato `.studium`, algoritmo, workflow ou segurança alterado; sem mudança visual.
