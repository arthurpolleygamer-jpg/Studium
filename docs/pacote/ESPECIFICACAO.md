# STUDIUM Content Package (SCP) 1.1

Formato aberto para levar aulas e questões ao STUDIUM em um único arquivo **`.studium`**. Qualquer ferramenta pode produzi-lo.

## 1. O arquivo
Um ZIP com extensão `.studium`. O `manifest.json` fica **na raiz do ZIP** (compacte o conteúdo da pasta, não a pasta). Textos em UTF-8.

```
manifest.json                  obrigatório
lessons/*.json                 aulas
questions/*.json               questões
curriculum/structure.json      assuntos do curso
curriculum/prerequisites.json  opcional
activities/*.json              atividades (prática com nome próprio, na trilha)
assessments/*.json             avaliações (prova com tempo e nota)
learning_paths/*.json          trilhas (a ordem do curso)
media/images/*.png             imagens (PNG, JPEG ou WebP, até 2 MB cada)
media/audio/*.mp3              áudios (MP3 ou M4A de preferência; OGG e WAV também; até 10 MB cada)
integrity/checksums.json       recomendado
references/  localization/       opcionais: ficam guardados, ainda não são importados
```
Cada JSON dessas pastas contém **um objeto ou uma lista de objetos**. Limites: 30 MB, 3.000 arquivos, 2 MB por JSON. Não são aceitos: scripts, executáveis, HTML, links simbólicos, senha, SVG como imagem.

## 2. manifest.json
```json
{
  "format": "studium-content-package",
  "format_version": "1.1.0",
  "package_id": "porcentagem-basica",
  "package_version": "1.0.0",
  "name": "Porcentagem básica",
  "description": "Curso curto de porcentagem.",
  "language": "pt-BR",
  "author": { "name": "Equipe de Conteúdo" },
  "created_at": "2026-12-27T12:00:00Z",
  "updated_at": "2026-12-27T12:00:00Z",
  "content_types": ["curriculum", "lessons", "questions"],
  "counts": { "lessons": 1, "questions": 2, "activities": 1, "assessments": 1, "learning_paths": 1 },
  "dependencies": [],
  "update_policy": "review",
  "authoring_tool": { "name": "Nome da ferramenta", "kind": "ai" },
  "rights": { "license": "Conteúdo próprio" }
}
```
- `authoring_tool.kind`: `ai`, `human` ou `mixed`. Diga a verdade: conteúdo de IA passa por uma confirmação de leitura.
- `counts` precisa bater com o que está no pacote.
- `dependencies`: `[{ "package_id": "outro-pacote", "version": ">=1.0.0" }]`.

## 3. Identidade e versões (o mais importante)
- `package_id`: nome fixo do pacote. **Nunca muda.**
- `content_id`: nome fixo de cada aula e questão, único no pacote. Pode ser um UUID ou algo como `aula-001`. **Nunca muda, mesmo que o título, o arquivo ou a ordem mudem.** Trocar o `content_id` cria um conteúdo novo e duplica.
- Ao mudar um conteúdo, suba o `content_version` dele e o `package_version`. Nos que não mudaram, não mexa.
- Versões têm três números: `1.0.0`.
- Retirar um conteúdo do pacote não o apaga do STUDIUM.

## 4. Textos
Todo texto é **Markdown simples**: `**negrito**`, `*itálico*`, listas, tabelas. Fórmulas em LaTeX entre cifrões: `$x^2$`. HTML não é aceito. Para um asterisco literal use `\*`; para multiplicação prefira `×`. Dinheiro se escreve `R$ 40`, com espaço.

## 5. Aula
```json
{
  "content_id": "aula-001",
  "content_type": "lesson",
  "schema_version": "1.0.0",
  "content_version": "1.0.0",
  "title": "O que é porcentagem",
  "description": "Uma frase que resume a aula (até 500 caracteres).",
  "curriculum_refs": ["porcentagem"],
  "blocks": [
    { "block_id": "b1", "type": "heading", "data": { "text": "Parte de cem", "level": 2 } },
    { "block_id": "b2", "type": "paragraph", "data": { "text": "Porcentagem compara uma parte com **100**." } },
    { "block_id": "b3", "type": "question_reference", "data": { "question_id": "questao-001" } }
  ]
}
```
O primeiro item de `curriculum_refs` diz o assunto da aula: um `node_id` de `curriculum/structure.json`, ou direto um código do catálogo do STUDIUM (`disciplina/assunto`).

| Bloco | `data` |
|---|---|
| `heading` | `text`, `level` (1 a 4) |
| `paragraph` | `text` |
| `rich_text` | `text` (Markdown) |
| `list` | `ordered`, `items` |
| `table` | `headers`, `rows` |
| `formula` | `notation: "latex"`, `expression` (sem cifrões) |
| `example` | `title?`, `body` |
| `callout` | `variant` (`info`, `tip`, `warning`, `definition`), `title?`, `body` |
| `quote` | `text`, `source?` |
| `code` | `language`, `code` |
| `image` | `file` (`media/...`), `alt` (descrição obrigatória), `caption?` |
| `audio` | `title` e `file` (`media/audio/...`), com `transcript` (o texto falado). **Sem `file`, a voz do aparelho do aluno lê o `transcript`** |
| `animation` | `description` (conta em texto o que a animação mostra) e `animation` (veja a seção 6) |
| `video` | `title`, `url` (https) |
| `question_reference` | `question_id`. A questão aparece no questionário da aula |
| `activity_reference` | `activity_id`. Mostra um aviso com o nome da atividade |
| `assessment_reference` | `assessment_id`. Mostra um aviso com o nome da prova |
| `divider` | (nada) |

Um tipo desconhecido fica guardado e aparece na prévia; a aula não pode ser publicada até ele ser substituído. Se o bloco é dispensável, marque `"required": false`.

## 6. Animação interativa
Uma animação é **descrita em dados**: o aplicativo desenha a cena, anima a diferença entre uma etapa e a seguinte, narra e confere os desafios. **Não escreva código, HTML nem SVG.**

```json
{
  "block_id": "b4",
  "type": "animation",
  "data": {
    "description": "Um quadro de 100 casas. Primeiro 25 casas ficam pintadas; depois o aluno pinta 40.",
    "animation": {
      "scene": "grid",
      "title": "Partes de cem",
      "controls": [ { "name": "p", "label": "Porcentagem", "min": 0, "max": 100, "step": 1, "value": 0 } ],
      "total": 100, "columns": 10, "filled": "p",
      "steps": [
        { "text": "O quadro tem 100 casas, todas vazias." },
        { "text": "Pintar {p} casas é pintar {p}% do quadro.", "values": { "p": 25 } },
        { "text": "Agora é com você: pinte 40%.", "ask": { "kind": "set", "control": "p", "value": 40, "hint": "Arraste até 40." } }
      ]
    }
  }
}
```

**Cenas** (`scene`). Se você omitir, o aplicativo escolhe pelos campos presentes.

| `scene` | Use para | Campos |
|---|---|---|
| `grid` | frações, porcentagem | `total` (até 200), `columns`, `filled` |
| `graph` | funções, física | `x`: [mín, máx], `y`: [mín, máx], `curves` (`id`, `expression`, `label?`, `color?`), `points?` (`id`, `x`, `y`, `label?`) |
| `number_line` | números, intervalos, tempo | `min`, `max`, `tick`, `points` (`id`, `at`, `label?`), `jumps?` (`id`, `from`, `to`, `label?`) |
| `bars` | comparar quantidades | `items` (`id`, `label`, `value`), `unit?`, `max?` |
| `sequence` | linha do tempo, processo, ciclo | `layout`: `line` ou `cycle`, `items` (`id`, `title`, `text?`) |
| `canvas` | qualquer outro desenho | `elements` num palco de **100 × 60**: `id`, `shape` (`circle` com `r`, `rect` com `w` e `h`, `line` e `arrow` com `x2` e `y2`, `text` com `text`), `x`, `y`, `text?`, `size?`, `color?`, `opacity?`, `label?` (nome lido em voz alta) |

- **Cores:** `violet`, `mint`, `amber`, `coral`, `cyan`, `gray`, `white`.
- **`controls`** (até 6): variáveis que o aluno move. `name` em minúsculas; `x`, `e` e `pi` são reservados.
- **Contas:** onde há número (`filled`, `value`, `at`, `points`…) pode haver uma expressão com as variáveis: `"2*a + 1"`. Valem `+ - * / ^`, parênteses, `sin cos tan sqrt abs ln log exp`. Em `curves`, use também `x`.
- **Textos** aceitam `{p}` ou `{p*80/100}`: aparece o valor do momento.

**Etapas** (`steps`, até 40). Cada uma muda só o que precisa:

| Campo | O que faz |
|---|---|
| `text` | o que aparece e o que é narrado. Obrigatório |
| `audio` | gravação da etapa (`media/audio/...`). **Sem ela, a voz do aparelho lê o `text`** |
| `values` | leva os controles a estes valores, com movimento |
| `visible` | lista de `id` à mostra. Sem ela, vale a da etapa anterior. Em `sequence`, um item novo por etapa |
| `highlight` | lista de `id` em destaque. Sem ela, destaca o que acabou de aparecer |
| `set` | só em `canvas`: muda propriedades de um elemento, como `{ "bola": { "x": 80, "color": "mint" } }` |
| `cue` | som curto: `next`, `reveal`, `highlight`, `success` ou `none`. Sem ele, o aplicativo escolhe pelo que a etapa faz |
| `ask` | desafio: a animação espera o aluno acertar (ou pular). Não vale nota |

**Desafios** (`ask`), sempre com `hint?`: `{ "kind": "tap", "target": "id" }` (tocar no elemento), `{ "kind": "set", "control": "p", "value": 40, "tolerance": 0 }` (ajustar o controle), `{ "kind": "choice", "options": ["a", "b"], "correct": 1 }` (começa em 0).

O que o aplicativo toca, em ordem: a gravação da etapa; sem ela, a voz do aparelho; sem voz em português, só o texto. Nada toca antes de o aluno apertar **Reproduzir**.

## 7. Questão
```json
{
  "content_id": "questao-001",
  "content_type": "question",
  "schema_version": "1.0.0",
  "content_version": "1.0.0",
  "question_type": "single_choice",
  "lesson_id": "aula-001",
  "statement": { "blocks": [ { "block_id": "e1", "type": "paragraph", "data": { "text": "Quanto é 25% de 80?" } } ] },
  "options": [
    { "option_id": "a", "text": "15" },
    { "option_id": "b", "text": "20" },
    { "option_id": "c", "text": "25" },
    { "option_id": "d", "text": "40" }
  ],
  "answer": { "type": "single_choice", "correct_option_ids": ["b"] },
  "explanation": { "blocks": [ { "block_id": "x1", "type": "paragraph", "data": { "text": "Um quarto de 80 é 20." } } ] },
  "difficulty": "basic"
}
```
- `difficulty`: `basic`, `intermediate`, `advanced`.
- Toda questão pertence a uma aula: use `lesson_id` ou um bloco `question_reference` na aula.
- O enunciado aceita uma imagem.
- `source` (opcional): de onde veio. `origin`: `authorial` (padrão), `official` ou `adapted`; as duas últimas exigem `year`.

| Tipo | Campos próprios | `answer` |
|---|---|---|
| `single_choice` | `options` | `correct_option_ids` (uma) |
| `multiple_select` | `options` | `correct_option_ids` |
| `true_false` | | `value` |
| `short_answer` | | `accepted` (lista), `case_sensitive?` |
| `numeric` | | `value`, `tolerance?`, `unit?` |
| `essay` | | `expected`, `criteria?` |
| `matching` | `left`, `right` (`item_id`, `text`) | `pairs` (`left_id`, `right_id`) |
| `ordering` | `items` | `ordered_ids` |
| `fill_blank` | lacunas `{{id}}` no enunciado | `blanks` (`blank_id`, `accepted`) |

Regras de uso:
- `single_choice` precisa de **4 ou 5 alternativas**; `multiple_select`, de 3 a 10.
- Respostas digitadas ignoram acentos e maiúsculas (a não ser com `case_sensitive`). Liste em `accepted` todas as formas corretas, com a principal primeiro. Números aceitam `3,5`, `3.5` e `7/2`.
- `matching` e `ordering` são embaralhados pelo aplicativo: escreva na ordem que quiser.
- `essay`: o aluno escreve, vê `expected` e `criteria` e diz se cobriu o essencial. Não entra em avaliação nem na revisão.

## 8. Atividade, avaliação e trilha
**Atividade** (`activities/`): prática com nome próprio, que entra na trilha logo depois da aula. Pode reaproveitar questões das aulas ou ter as dela (questão sem `lesson_id`).
```json
{
  "content_id": "atividade-001",
  "content_type": "activity",
  "content_version": "1.0.0",
  "title": "Treino de porcentagem",
  "description": "Uma frase que resume a prática.",
  "lesson_id": "aula-001",
  "instructions": [ { "block_id": "i1", "type": "paragraph", "data": { "text": "Resolva sem calculadora." } } ],
  "question_ids": ["questao-001", "questao-002"]
}
```
Sem `lesson_id`, informe `curriculum_refs`. `xp_reward` é opcional.

**Avaliação** (`assessments/`): prova com tempo, em Simulados. Não aceita `essay`.
```json
{
  "content_id": "prova-001",
  "content_type": "assessment",
  "content_version": "1.0.0",
  "title": "Prova de porcentagem",
  "description": "Feche o assunto com uma prova curta.",
  "duration_minutes": 20,
  "question_ids": ["questao-001", "questao-002"]
}
```

**Trilha** (`learning_paths/`): cada etapa é **um assunto diferente**, com aulas e atividades na ordem.
```json
{
  "content_id": "trilha-001",
  "content_type": "learning_path",
  "content_version": "1.0.0",
  "title": "Porcentagem do zero",
  "description": "Da ideia ao cálculo.",
  "stages": [
    {
      "stage_id": "e1",
      "curriculum_ref": "porcentagem",
      "requires": [],
      "items": [ { "content_id": "aula-001" }, { "content_id": "atividade-001", "required": false } ]
    }
  ]
}
```
`requires` cita `stage_id` de etapas que precisam ser concluídas antes. Um administrador aplica a trilha depois que as aulas estão no ar.

## 9. Assuntos: curriculum/structure.json
```json
{ "nodes": [ { "node_id": "porcentagem", "name": "Porcentagem", "ref": "matematica/porcentagem" } ] }
```
`ref` é o código no catálogo do STUDIUM. Sem ele, quem importa escolhe o assunto na tela (uma vez; vale para as próximas versões). `parent_id` monta a hierarquia do curso.

## 10. Conferência: integrity/checksums.json
```json
{ "algorithm": "sha256", "files": { "lessons/aula-001.json": "<sha-256 em hexadecimal>" } }
```

## 11. O que faz o pacote ser recusado
**O pacote inteiro:** falta de manifesto, formato incompatível, JSON malformado, `content_id` repetido ou ausente, contagem diferente do manifesto, checksum que não bate, hierarquia com laço ou referência quebrada.
**Só o item:** campo obrigatório ausente, gabarito que aponta alternativa inexistente ou não combina com o tipo, alternativas repetidas, bloco inválido, imagem ausente, aula ou questão citada que não existe.

## 12. Regras de escrita do STUDIUM
- Uma aula boa alterna texto curto, uma animação ou exemplo e uma verificação. Não ponha animação só como enfeite: ela precisa mostrar algo que o texto não mostra.
- Escreva `text` e `transcript` para serem ouvidos: frases curtas, sem abreviações.
- Na explicação, **não cite a letra** da alternativa ("letra B"): descreva o conteúdo. A ordem pode mudar.
- Explique por que a resposta está certa, e não só qual é.
- Se citar lei, quem revisar precisará vincular a fonte oficial vigente.
- Não invente fontes, dados ou questões "oficiais".
