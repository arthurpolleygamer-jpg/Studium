# Validação do motor (8ª instrução)

## Situação: ETAPA NÃO CONCLUÍDA
| Critério | Situação |
|---|---|
| 1. Fluxo com um PDF **real autorizado** | **PENDENTE**: nenhum foi fornecido |
| 2. Identificar e estruturar questões | cumprido nos documentos sintéticos |
| 3. Classificação explicável e rastreável | cumprido (termos, pontos, regra e versão) |
| 4. Incertos vão para revisão | cumprido |
| 5. Revisão humana | cumprido |
| 6. Publicação no CMS | cumprido |
| 7. Uso em trilha | cumprido (aluno respondeu a lição) |
| 8. Regressão | cumprido |
| 9. Histórico preservado | cumprido |

## Medidas em 26/12/2026 (22 documentos sintéticos)
Extração: títulos 44/44, parágrafos 27/27, tabelas 4/4, fórmulas 3/3, 0 palavras perdidas.
Estrutura: questões 72/72, limites 72/72, alternativas 253/257, gabaritos 57/57, inventados 0, explicações 5/5.
Classificação (dicionário tratado como conferido): 37 certas, 2 erradas, 39 pendentes (14 deviam mesmo ficar; em 21 o assunto certo está entre os candidatos; em 4 não).
Duplicidade: 2/2 pares, 0 a mais.

**Leia com cuidado.** O motor foi corrigido olhando estes documentos, então os números acima são otimistas. O que se aproxima do comportamento em material novo é a PRIMEIRA leitura de cada conjunto feito depois:

| Conjunto inédito | Questões | Gabaritos | Gabarito errado ou inventado |
|---|---|---|---|
| 1º (4 documentos) | 10/14 | 6/9 | 0 |
| 2º (3 documentos) | 5/9 | 3/6 | 0 |
| 3º (2 documentos) | 7/7 | 4/5 | 0 |

São poucos documentos e foram escritos pela mesma mão que o motor. Só material real dirá o resto. Os resultados esperados foram escritos a partir das fontes, antes de rodar o motor, e ainda precisam da conferência de alguém da disciplina.

## Falhas conhecidas
- `apostila.pdf`: o arquivo grava "m/s²" como "m/s2". O motor não altera; avisa na revisão.
- `formulas.pdf` questão 4: sugere mol e massa molar, esperado estequiometria. `aula.md`: "razão entre" puxa razão e proporção em vez de porcentagem. São termos do dicionário, a decidir na conferência.

## Como reproduzir
- Fluxo integral pela interface: `node --import tsx --test tests/e2e-integral.test.ts` (com `STUDIUM_SHOTS=pasta` salva as telas). Precisa do Playwright.
- Medidas: `npm run engine:eval` (`-- --detalhes` mostra termos e pontos; `-- --json saida.json` grava).
- Regressão: `node --import tsx --test tests/engine-corpus.test.ts`. Compara com `tests/corpus/referencia.json`, que só deve subir (`ATUALIZAR=1` aceita uma melhora).

## Como medir com um PDF real
1. `npm run engine:eval -- --modelo prova.pdf` cria `prova.pdf.expected.json` com o que o motor leu.
2. Uma pessoa **corrige** esse arquivo contra o documento e escreve em `review` quem conferiu.
3. `npm run engine:eval -- pasta` mostra as quatro medidas.
4. O fluxo pela interface: Painel › Materiais › enviar, com os direitos de uso informados.

## Política de atualização
Mudar regra, termo, ajuste ou árvore **não altera nada sozinho**. A tela Dicionário curricular mostra os materiais afetados; alguém pede "Classificar de novo". Escolha humana e conteúdo publicado nunca mudam por reprocessamento. Regra que estraga classificação confirmada é barrada, salvo aceite registrado.
