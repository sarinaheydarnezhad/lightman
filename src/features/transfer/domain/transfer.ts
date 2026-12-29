import { normalizeWord, splitArticle } from '@/features/study/domain/vocabulary';
import type { Card, CardExample } from '@/features/study/domain/card';

export type TransferFormat = 'csv' | 'tsv' | 'xlsx' | 'apkg';

export class SpreadsheetUnsafeCsvError extends Error {
  readonly code = 'spreadsheet_unsafe_csv';
  constructor() {
    super(
      'CSV cannot safely represent this text for spreadsheets. Choose XLSX to preserve all content as text.',
    );
  }
}

export interface TransferCard {
  readonly deckName: string;
  readonly frontText: string;
  readonly meaning: string;
  readonly article?: string | null;
  readonly plural?: string | null;
  readonly phonetic: string | null;
  readonly category: string | null;
  readonly examples: readonly CardExample[];
  readonly tags?: readonly string[];
  readonly extra?: Readonly<Record<string, string>>;
}

export interface ImportIssue {
  readonly location: string;
  readonly message: string;
}
export interface ImportRecord {
  readonly location: string;
  readonly card: TransferCard;
}
export interface ParsedImport {
  readonly records: readonly ImportRecord[];
  readonly issues: readonly ImportIssue[];
}
export interface TransferAdapter {
  parse(bytes: Uint8Array, fallbackDeck: string): Promise<ParsedImport>;
  serialize(cards: readonly TransferCard[], deckNames: readonly string[]): Promise<Uint8Array>;
}
export function normalizeIdentity(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}
export function duplicateKey(
  card: Pick<TransferCard, 'deckName' | 'frontText' | 'meaning'>,
): string {
  return JSON.stringify([
    normalizeIdentity(card.deckName),
    normalizeWord(splitArticle(card.frontText).frontText),
    normalizeWord(card.meaning),
  ]);
}
export function cardToTransfer(card: Card, deckName: string): TransferCard {
  return {
    deckName,
    frontText: card.frontText,
    ...(card.article ? { article: card.article } : {}),
    ...(card.plural ? { plural: card.plural } : {}),
    meaning: card.meaning,
    phonetic: card.phonetic,
    category: card.category,
    examples: card.examples,
  };
}
