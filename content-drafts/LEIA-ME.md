# Rascunhos de termos curriculares

**PENDENTES DE VALIDAÇÃO.** Na partida, o servidor carrega estes termos como RASCUNHO: eles mostram candidatos, mas não classificam até alguém conferir em Painel › Dicionário curricular. Uma pessoa responsável por cada disciplina precisa conferir antes.

`termos-etapa-1.txt`: os 78 tópicos da primeira etapa do ENEM, um por linha, campos separados por `|`:
identificador · descrição · palavras-chave · sinônimos · expressões · termos ambíguos (não classificam sozinhos) · exclusões (eliminam só este tópico) ·
2 exemplos positivos (`;;`) · 2 negativos (`;;`), cada um com `=>` e o tópico certo. O lugar na árvore vem do identificador.

Conferência automática feita em 26/12 com um comparador descartável: os 156 exemplos positivos caem no próprio tópico com folga, e nenhum dos 156
negativos é aceito nele. Isso prova coerência entre os rascunhos, **não** qualidade em material real: os exemplos foram escritos pela mesma mão que os termos.
