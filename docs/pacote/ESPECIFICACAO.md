# STUDIUM Content Package (SCP) 1.0

Formato aberto para levar aulas e questões ao STUDIUM em um único arquivo **`.studium`**. Qualquer ferramenta pode produzi-lo.

## 1. O arquivo
Um ZIP com extensão `.studium`. O `manifest.json` fica **na raiz do ZIP** (compacte o conteúdo da pasta, não a pasta). Textos em UTF-8.

```
manifest.json                  obrigatório
lessons/*.json                 aulas
questions/*.json               questões
curriculum/structure.json      assuntos do curso
curriculum/prerequisites.json  opcional
media/images/*.png             imagens (PNG, JPEG ou WebP, até 2 MB cada)
integrity/checksums.json       recomendado
references/  localization/  activities/  assessments/  learning_paths/   opcionais: ficam guardados, ainda não são importados
```
Cada JSON de `lessons/` e `questions/` contém **um objeto ou uma lista de objetos**. Limites: 30 MB, 3.000 arquivos, 2 MB por JSON. Não são aceitos: scripts, executáveis, HTML, links simbólicos, senha, SVG como imagem.

## 2. manifest.json
```json
{
  "format": "studium-content-package",
  "format_version": "1.0.0",
  "package_id": "porcentagem-basica",
  "package_version": "1.0.0",
  "name": "Porcentagem básica",
  "description": "Curso curto de porcentagem.",
  "language": "pt-BR",
  "author": { "name": "Equipe de Conteúdo" },
  "created_at": "2026-12-27T12:00:00Z",
  "updated_at": "2026-12-27T12:00:00Z",
  "content_types": ["curriculum", "lessons", "questions"],
  "counts": { "lessons": 1, "questions": 2 },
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
| `video`, `audio` | `title`, `url` (https). Arquivo dentro do pacote ainda não é exibido |
| `question_reference` | `question_id`. A questão aparece no questionário da aula |
| `activity_reference` | `activity_id`. Ainda não exibido |
| `divider` | (nada) |

Um tipo desconhecido fica guardado e aparece na prévia; a aula não pode ser publicada até ele ser substituído. Se o bloco é dispensável, marque `"required": false`.

## 6. Questão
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

**Hoje o aplicativo usa só `single_choice`, com 4 ou 5 alternativas.** Os outros tipos são conferidos e guardados, mas ainda não viram atividade.

## 7. Assuntos: curriculum/structure.json
```json
{ "nodes": [ { "node_id": "porcentagem", "name": "Porcentagem", "ref": "matematica/porcentagem" } ] }
```
`ref` é o código no catálogo do STUDIUM. Sem ele, quem importa escolhe o assunto na tela (uma vez; vale para as próximas versões). `parent_id` monta a hierarquia do curso.

## 8. Conferência: integrity/checksums.json
```json
{ "algorithm": "sha256", "files": { "lessons/aula-001.json": "<sha-256 em hexadecimal>" } }
```

## 9. O que faz o pacote ser recusado
**O pacote inteiro:** falta de manifesto, formato incompatível, JSON malformado, `content_id` repetido ou ausente, contagem diferente do manifesto, checksum que não bate, hierarquia com laço ou referência quebrada.
**Só o item:** campo obrigatório ausente, gabarito que aponta alternativa inexistente ou não combina com o tipo, alternativas repetidas, bloco inválido, imagem ausente, aula ou questão citada que não existe.

## 10. Regras de escrita do STUDIUM
- Na explicação, **não cite a letra** da alternativa ("letra B"): descreva o conteúdo. A ordem pode mudar.
- Explique por que a resposta está certa, e não só qual é.
- Se citar lei, quem revisar precisará vincular a fonte oficial vigente.
- Não invente fontes, dados ou questões "oficiais".
