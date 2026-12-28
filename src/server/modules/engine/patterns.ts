/** Padrões de linguagem cadastrados. Todos ficam AQUI, com nome: nenhuma expressão solta espalhada pelo motor. */
export const P = {
  strongQuestion: /^(?:quest[ãa]o|exerc[íi]cio|pergunta)\s*(?:n[º°o]?\.?\s*)?(\d{1,4})(?!\d)\s*(?:[-–—.:)|]+\s*|\s+(?=[("“A-ZÀ-Ý])|$)/i,
  weakQuestion: /^(\d{1,3})\s*(?:[-–—]\s*[.)]|[.)]|\s[-–—])\s*(?=[^\d\s])/,
  /** Um rótulo só vira alternativa se fizer parte de uma sequência A, B, C… (ver recognize.ts). */
  option: /^(?:\(\s*([A-Ea-e])\s*\)|\[\s*([A-E])\s*\]|([A-Ea-e])\s*\)|([A-Ea-e])\s*\.(?=\s)|([A-E])\s+[-–—](?=\s)|([Ⓐ-Ⓔⓐ-ⓔ]))\s*(?=\S)/,
  bareOption: /^([A-E])\s+(?![-–—]\s|[).\]])(?=\S)/,
  inlineKey: /^(?:gabarito|gab\.?|resposta(?:\s+correta)?|r(?:esp)?\.?(?=\s*:)|alternativa\s+correta|letra\s+correta)\s*[:\-–—]?\s*(?:(?:letra|alternativa|op[çc][ãa]o)\s+)?["“(\[]?\s*([A-Ea-e]|certo|errado|certa|errada|verdadeir[oa]|fals[oa]|anulada)\s*(?:["”)\].:;,\-–—]+\s*(.*))?$/is,
  textAnswer: /^(?:resposta(?:\s+esperada)?|r(?:esp)?\.?(?=\s*:)|padr[ãa]o\s+de\s+resposta|gabarito)\s*[:\-–—]\s*(.+)$/is,
  explanation: /^(?:coment[áa]rios?|resolu[çc][ãa]o|explica[çc][ãa]o|justificativa|solu[çc][ãa]o)(?:\s+(?:da\s+quest[ãa]o(?:\s+\d+)?|do\s+professor))?\s*(?:[:\-–—.]\s*(.*)|$)/is,
  source: /^(?:fonte|origem)\s*:\s*(.+)$/is,
  /** (ENEM 2019), (FUVEST-SP/2020 - 1ª fase)… no começo do enunciado. */
  examTag: /^[(\[]\s*([A-ZÀ-Ý][A-Za-zÀ-ÿ0-9 .,\/ªº°\-–]{1,60}?\b(?:19|20)\d{2}\b[^)\]]{0,40})[)\]]\s*/,
  keyHeading: /^(?:gabaritos?|respostas|folha\s+de\s+respostas)(?:\s+(?:oficial|preliminar|definitivo|comentado|comentadas|das?\s+quest[õo]es|dos\s+exerc[íi]cios))*\s*:?$/i,
  commentedKey: /comentad/i,
  keyPair: /(?<![\d,.])(\d{1,3})\s*(?:[-–—.:)=]\s*|\s+)(?:letra\s+)?([A-Ea-e]|certo|errado|anulada|x|\*)(?![A-Za-zÀ-ÿ\d])/gi,
  sharedText: /^(?:textos?\b|leia\b|considere\b|observe\b|analise\b|com base\b|a partir\b|utilize\b|as quest[õo]es\b).{0,200}?\bquest(?:[õo]es|[ãa]o)\s+(?:de\s+)?(?:n[º°]?\s*)?(\d{1,3})\s*(?:a|e|at[ée]|[-–—])\s*(\d{1,3})\b/is,
  exercises: /^(?:\d+(?:\.\d+)*\.?\s+)?(?:lista\s+de\s+)?(?:exerc[íi]cios?|quest[õo]es|atividades?|simulado|teste\s+seus\s+conhecimentos|para\s+praticar|pratique|hora\s+de\s+praticar)\b/i,
  references: /^(?:\d+(?:\.\d+)*\.?\s+)?(?:refer[êe]ncias(?:\s+bibliogr[áa]ficas)?|bibliografia|obras\s+consultadas)\s*:?$/i,
  referenceLine: /^[A-ZÀ-Ý][A-ZÀ-Ý'\-]{1,}(?:\s+[A-ZÀ-Ý]{2,})*,\s.+\b(?:1[89]|20)\d{2}\b|^dispon[íi]vel\s+em\s*:/i,
  definition: /^(?:defini[çc][ãa]o|conceito)\s*(?:\d+\s*)?[:\-–—.]|^[^.!?:]{2,80}?\s(?:é|são)\s+(?:definid[oa]s?|chamad[oa]s?|denominad[oa]s?|entendid[oa]s?|conhecid[oa]s?\s+como)\b|^(?:denomina-se|chama-se|define-se|entende-se\s+por)\b/i,
  definitionHeading: /\b(?:defini[çc](?:[ãa]o|[õo]es)|conceitos?)\b|^o que (?:é|são)\b/i,
  example: /^(?:por\s+)?exemplos?\b\s*(?:\d+\s*)?(?:[:\-–—.]|$)|^ex\.\s*:/i,
  exampleHeading: /^(?:\d+(?:\.\d+)*\.?\s+)?exemplos?\b/i,
  note: /^(?:observa[çc][ãa]o|obs\.?|aten[çc][ãa]o|importante|dica|aten[çc][ãa]o|nota|cuidado|lembre-se)\s*[:\-–—!]/i,
  judgment: /\(\s*\)\s*(?:certo|verdadeiro|c|v)\b[\s\S]*\(\s*\)\s*(?:errado|falso|e|f)\b/i,
  judgmentCommand: /\bjulgue\b/i,
  needsImage: /\b(?:a|na|da)\s+(?:figura|imagem|charge|tirinha|ilustra[çc][ãa]o|fotografia)\b|\b(?:o|no|do)\s+(?:gr[áa]fico|mapa|esquema|quadrinho|infogr[áa]fico|diagrama)\b/i,
  listItem: /^(?:[-•*–—▪‣◦]|\d{1,3}[.)]|[a-z]\)|[IVXLC]{1,6}\s*[-–—.)])\s+\S/,
  pageNumber: /^(?:p[áa]g(?:ina|\.)?\s*)?[-–—]?\s*\d{1,4}\s*(?:[-–—]|(?:de|\/)\s*\d{1,4})?$/i,
  /** gabarito perdido no meio de um texto: a separação dos blocos falhou */
  embeddedKey: /(?:^|\s)gab(?:arito)?\s*[.:]\s*(?:letra\s+)?[A-E]\b/i,
  /** o PDF entregou o expoente como algarismo comum: m/s2, cm3 */
  lostExponent: /\d\s?(?:[kcdm]?m[23]|[kcm]?m\/s2)(?![\p{L}\d])/u,
  markedCorrect: /\s*(?:\((?:correta|certa|gabarito)\)|✓|✔)\s*$/i,
} as const;
export const isAnnulled = (s: string): boolean => /^(?:anulada|x|\*)$/i.test(s);
