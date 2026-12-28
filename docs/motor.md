# Motor de reconhecimento de materiais (sem IA)

Migração `0025_content_engine`. Código em `src/server/modules/engine/`. Telas: **Materiais** e **Dicionário curricular**.

## Caminho do arquivo
| Módulo da 7ª instrução | Onde está |
|---|---|
| A. Ingestion | `documents.ts` |
| B. Extractor | `extract.ts`, `extract-pdf.ts`, `extract-docx.ts`, `docx-file.ts`, `group.ts` |
| C. Normalizer | `normalize.ts` |
| D. Structure / E. Question | `recognize.ts`, `patterns.ts` |
| F. Classifier + regras | `classify.ts`, `dictionary.ts`, `classifiable.ts` |
| G. Relationship | `element_nodes` (assuntos), caminho de títulos, texto de apoio. **Objetivos de aprendizagem ainda não existem como cadastro.** |
| H. Duplicate | `duplicates.ts` |
| I. Validation | `elements.ts` |
| J. Publisher | `publisher.ts` (só cria rascunho) |

Orquestração: `pipeline.ts` (estados e fila), `isolated.ts` + `worker.ts` (leitura em processo separado, 120 s e 768 MB no máximo).

## Regras que não podem ser quebradas
- O original e o texto extraído não mudam (gatilho no banco). Correção humana fica em `document_elements.edited`; reprocessar preserva tudo em que alguém mexeu.
- Gabarito: só o que o documento diz. Conflito, anulação, número repetido, letra inexistente ou contagem numérica ambígua viram aviso.
- Na dúvida, o texto fica visível. Linha que parece alternativa nunca é tratada como cabeçalho; letra faltando na sequência bloqueia a aprovação.
- Termo em rascunho mostra candidato, mas não sugere. Regra só ativa depois de testada **na versão atual**.
- Duplicata é apontada, nunca apagada nem fundida.
- Aprovar um item cria no máximo um rascunho; publicar segue no CMS com outra pessoa.
- "Aprovado" e "Publicado" são calculados dos itens, não gravados.

## Rastreabilidade (migração 0026)
`processing_runs`: cada processamento, com versão do motor, das regras (`engine_changes.id`) e da árvore, responsável, resultado anterior e novo. `engine_changes`: antes e depois de termo, regra e ajuste. `element_events`: o que cada pessoa fez em cada item, com observações; atravessa separar e unir. As três só aceitam acréscimo.
Estados do item: classificado automaticamente, aguardando revisão, revisado, aprovado, rascunho no CMS, publicado, devolvido pelo CMS, rejeitado (calculados). Extraído e estruturado são estados do material.
Medidas, limites e reprodução: `docs/validacao.md`.

## Classificação
Pesos: sinônimo e expressão 4, palavra-chave 2, ambíguo 1; no título ×1,5, na alternativa ×0,5. Cada termo conta uma vez. Status: **heurística, não calibrada**.
Palavras soltas não bastam: exige termo composto, regra ou três palavras.
Desempate: exclusão (só aquele assunto) → termo mais longo → diferença menor que a margem vai para uma pessoa. Ajustes na tela: mínimo 4 pontos, margem 25%.

## Reversão
`npm run db:restore` com a cópia `backups/antes-de-0025…db` e o pacote de código anterior (`studium-codigo-2026-12-26.zip`). Materiais enviados depois da migração se perdem nessa volta.

## Dívidas conhecidas
- PDF digitalizado, texto dentro de imagem e caixas de texto do Word não são lidos (há aviso).
- Tabela do PDF sem linhas alinhadas pode sair como parágrafos.
- Certo/errado e discursiva ficam guardadas: o app ainda não tem essas atividades (fase F).
- Fração, raiz e expoente do PDF são reconstruídos pelos traços e posições; fórmulas com matriz, somatório com limites ou integral precisam de conferência.
- Separar e unir exigem o texto lido, sem correção manual.
- Só foi testado com material inventado. Falta medir com provas e apostilas reais.
