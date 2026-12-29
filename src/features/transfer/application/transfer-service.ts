import type { Application } from '@/core/application/create-application';
import { splitArticle } from '@/features/study/domain/vocabulary';
import { languageTag } from '@/core/domain/values';
import type { Repositories } from '@/core/ports/repositories';
import { validateDeckTitle, type Deck } from '@/features/decks/domain/deck';
import { validateCardContent } from '@/features/study/domain/card';
import {
  cardToTransfer,
  duplicateKey,
  normalizeIdentity,
  type ImportIssue,
  type ImportRecord,
  type ParsedImport,
  type TransferAdapter,
  type TransferCard,
  type TransferFormat,
} from '../domain/transfer';

export interface ImportPreviewRow {
  location: string;
  card: TransferCard;
  status: 'ready' | 'duplicate';
}
export interface ImportPreview {
  readonly fileName?: string;
  readonly format: TransferFormat;
  readonly decks: readonly string[];
  readonly totalCards: number;
  readonly newCards: number;
  readonly duplicates: number;
  readonly invalidRows: number;
  readonly issues: readonly ImportIssue[];
  readonly columns?: readonly string[];
  readonly rows?: readonly ImportPreviewRow[];
}
export interface ImportSummary {
  imported: number;
  duplicatesSkipped: number;
  invalidSkipped: number;
  issues: ImportIssue[];
}

export function createTransferService(
  app: Pick<Application, 'createDeck' | 'createCard' | 'listCardsForDeck'> &
    Partial<Pick<Application, 'assertLearningAccess'>>,
  repositories: Pick<Repositories, 'decks' | 'cards'>,
  adapters: Record<TransferFormat, TransferAdapter>,
) {
  const plans = new WeakMap<ImportPreview, ParsedImport>();
  let pendingPreview: ImportPreview | null = null;
  let saving = false;

  // The selected account/guest database is the source of personal decks.
  const listExportableDecks = async () =>
    (await repositories.decks.list()).filter((deck) => !deck.collectionId);

  async function classify(parsed: ParsedImport) {
    const decks = await repositories.decks.list({ includeArchived: true });
    const matched = new Map<string, Deck>();
    const keys = new Set<string>();
    for (const deck of decks) {
      if (deck.collectionId) continue;
      const name = normalizeIdentity(deck.name);
      if (!matched.has(name) || matched.get(name)?.archivedAt) matched.set(name, deck);
      for (const card of await repositories.cards.listByDeck(deck.id, { includeArchived: true }))
        keys.add(duplicateKey(cardToTransfer(card, deck.name)));
    }
    const issues = [...parsed.issues];
    const records: ImportRecord[] = [];
    let duplicates = 0;
    for (const record of parsed.records) {
      try {
        const card = {
          ...record.card,
          ...validateCardContent(record.card),
          ...(!record.card.article ? splitArticle(record.card.frontText) : {}),
          deckName: validateDeckTitle(record.card.deckName),
        };
        const key = duplicateKey(card);
        if (keys.has(key)) {
          duplicates++;
          continue;
        }
        const deck = matched.get(normalizeIdentity(card.deckName));
        if (deck?.archivedAt)
          throw new Error('Matching deck was deleted. Import into a different deck.');
        keys.add(key);
        records.push({ location: record.location, card });
      } catch (error) {
        issues.push({
          location: record.location,
          message: error instanceof Error ? error.message : 'Invalid card.',
        });
      }
    }
    return { records, issues, duplicates, matched };
  }

  return {
    listExportableDecks,
    pendingPreview: (): ImportPreview | null => pendingPreview,
    async preview(
      format: TransferFormat,
      bytes: Uint8Array,
      fileName: string,
    ): Promise<ImportPreview> {
      if (bytes.length > 50 * 1024 * 1024) throw new Error('Files must be smaller than 50 MB.');
      const fallbackDeck =
        fileName.replace(/\.(csv|tsv|txt|xlsx|xls|apkg|colpkg)$/i, '').trim() || 'Imported cards';
      const parsed = await adapters[format].parse(bytes, fallbackDeck);
      const classified = await classify(parsed);
      const readyLocations = new Set(classified.records.map(({ location }) => location));
      const names = new Map<string, string>();
      parsed.records.forEach(({ card }) =>
        names.set(normalizeIdentity(card.deckName), card.deckName.trim()),
      );
      const columns = [
        ...new Set(parsed.records.flatMap(({ card }) => Object.keys(card.extra ?? {}))),
      ];
      const rows = parsed.records.map(({ location, card }) => ({
        location,
        card,
        status: readyLocations.has(location) ? ('ready' as const) : ('duplicate' as const),
      }));
      const preview: ImportPreview = {
        fileName,
        format,
        decks: Object.freeze([...names.values()]),
        totalCards: parsed.records.length + parsed.issues.length,
        newCards: classified.records.length,
        duplicates: classified.duplicates,
        invalidRows: classified.issues.length,
        issues: Object.freeze(classified.issues),
        columns: Object.freeze(columns),
        rows: Object.freeze(rows),
      };
      if (pendingPreview) plans.delete(pendingPreview);
      plans.set(preview, parsed);
      pendingPreview = preview;
      return preview;
    },
    cancel(preview: ImportPreview) {
      plans.delete(preview);
      if (pendingPreview === preview) pendingPreview = null;
    },
    async confirm(
      preview: ImportPreview,
      editedRows: readonly ImportPreviewRow[] = preview.rows ?? [],
    ): Promise<ImportSummary> {
      if (saving) throw new Error('An import is already being saved.');
      const parsed = plans.get(preview);
      if (!parsed) throw new Error('Select and preview a file before confirming.');
      saving = true;
      try {
        const selected = new Set(editedRows.map((row) => row.location));
        const edited: ParsedImport = {
          records: parsed.records
            .filter((record) => selected.has(record.location))
            .map((record) => {
              const row = editedRows.find((candidate) => candidate.location === record.location);
              return row ? { ...record, card: row.card } : record;
            }),
          issues: parsed.issues,
        };
        const classified = await classify(edited);
        const newDecks = new Set(
          classified.records
            .map(({ card }) => normalizeIdentity(card.deckName))
            .filter((name) => !classified.matched.has(name)),
        );
        if (newDecks.size) await app.assertLearningAccess?.('deck', newDecks.size);
        if (classified.records.length)
          await app.assertLearningAccess?.('card', classified.records.length);
        const summary: ImportSummary = {
          imported: 0,
          duplicatesSkipped: classified.duplicates,
          invalidSkipped: classified.issues.length,
          issues: [...classified.issues],
        };
        for (const { card, location } of classified.records) {
          try {
            const name = normalizeIdentity(card.deckName);
            let deck = classified.matched.get(name);
            if (!deck) {
              deck = await app.createDeck({
                name: card.deckName,
                description: '',
                language: languageTag('en'),
                textAlignment: 'ltr',
                typographySize: 'medium',
              });
              classified.matched.set(name, deck);
            }
            await app.createCard({
              deckId: deck.id,
              frontText: card.frontText,
              article: card.article,
              plural: card.plural,
              meaning: card.meaning,
              phonetic: card.phonetic,
              category: card.category,
              examples: card.examples,
            });
            summary.imported++;
          } catch (error) {
            summary.invalidSkipped++;
            summary.issues.push({
              location,
              message: error instanceof Error ? error.message : 'Unable to save card.',
            });
          }
        }
        plans.delete(preview);
        if (pendingPreview === preview) pendingPreview = null;
        return summary;
      } finally {
        saving = false;
      }
    },
    async export(format: TransferFormat, deckId?: string): Promise<Uint8Array> {
      const decks = (await listExportableDecks()).filter((deck) => !deckId || deck.id === deckId);
      if (deckId && !decks.length) throw new Error('Selected deck is unavailable.');
      const cards = [] as TransferCard[];
      for (const deck of decks) {
        if ((await repositories.cards.listIntegrityIssues?.(deck.id))?.length)
          throw new Error(
            'Export is incomplete because a card needs integrity repair. Original records and history were retained; preserve the database before controlled recovery.',
          );
        for (const card of await app.listCardsForDeck(deck.id))
          cards.push(cardToTransfer(card, deck.name));
      }
      return adapters[format].serialize(
        cards,
        decks.map((deck) => deck.name),
      );
    },
  };
}
export type TransferService = ReturnType<typeof createTransferService>;
