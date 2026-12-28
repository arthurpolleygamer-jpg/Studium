/**
 * Contratos do motor de reconhecimento. O fluxo é: arquivo → RawBlock (o que está escrito e onde) → StructBlock (o que cada
 * bloco parece ser) → ElementDraft (questão ou trecho de conteúdo). Nada aqui conhece banco, CMS ou árvore curricular.
 */
export const FORMATS = ['pdf', 'docx', 'txt', 'md', 'csv', 'json'] as const;
export type Format = (typeof FORMATS)[number];

export interface RawBlock {
  kind: 'text' | 'heading' | 'table' | 'record';
  /** Como saiu do arquivo (linhas separadas por \n). Nunca é alterado depois. */
  raw: string;
  /** Texto normalizado. As operações aplicadas ficam em `ops`. */
  text: string;
  ops: string[];
  page: number | null;
  /** Nível de título dado pelo ESTILO do documento (Word, Markdown, tamanho da letra no PDF). */
  level: number | null;
  bold: boolean;
  /** Havia espaço em branco antes deste bloco. */
  gap: boolean;
  zone: 'body' | 'header' | 'footer';
  cells?: string[][];
  record?: RecordQuestion;
  /** Trecho com desenho ou imagem que o leitor não consegue trazer. */
  image?: boolean;
}
export interface RecordQuestion { number: string | null; statement: string; options: string[]; correct: string; explanation: string; source: string }
export interface RawDocument { title: string | null; blocks: RawBlock[]; pages: number | null; warnings: string[] }

export const BLOCK_TYPES = [
  'heading', 'paragraph', 'list_item', 'table', 'formula', 'definition', 'example', 'note', 'reference', 'question', 'option', 'answer_key', 'explanation',
  'source', 'shared_text', 'header', 'footer', 'page_number', 'record',
] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];
export interface StructBlock extends RawBlock { type: BlockType; /** posição do bloco pai (título ou início da questão) */ parent: number | null }

/** Aviso do reconhecedor: algo que uma pessoa precisa olhar. */
export interface Flag { code: string; message: string }
export type QuestionKind = 'objective' | 'judgment' | 'discursive';
export interface QuestionContent {
  number: string | null; kind: QuestionKind; support: string; statement: string; options: { label: string; text: string }[];
  /** posição da alternativa correta; nula = o documento não informa (o motor NUNCA supõe). */
  correct: number | null; answer: string; explanation: string; source: string;
  /** texto dentro da questão que o motor não soube encaixar. */
  leftover: string;
}
export const PART_TYPES = ['paragraph', 'list_item', 'table', 'formula', 'definition', 'example', 'note', 'reference'] as const;
export type PartType = (typeof PART_TYPES)[number];
export interface SectionContent { title: string; path: string[]; parts: { type: PartType; text: string }[] }

export interface ElementBase { first: number; last: number; page: number | null; path: string[]; flags: Flag[] }
export type ElementDraft = ElementBase & ({ kind: 'question'; data: QuestionContent } | { kind: 'section'; data: SectionContent });
export interface Recognition { blocks: StructBlock[]; elements: ElementDraft[]; flags: Flag[] }

/** Falha de leitura causada pelo ARQUIVO (não por defeito nosso): vira 422 com mensagem para o autor. */
export class ExtractError extends Error {}

export const LIMITS = {
  maxFileBytes: 5 * 1024 * 1024, maxPdfBytes: 25 * 1024 * 1024,
  maxTextChars: 1_000_000,
  maxBlocks: 5000,
  maxItemChars: 20_000,
  maxTableCells: 5000,
  maxZipEntries: 500,
  maxUncompressed: 30 * 1024 * 1024,
  maxXmlNodes: 1_000_000,
  maxXmlDepth: 200,
} as const;
