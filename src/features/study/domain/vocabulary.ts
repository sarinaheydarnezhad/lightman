import type { Card } from './card';

export function normalizeWord(value: string) {
  return value
    .normalize('NFC')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLowerCase()
    .replace(/[\u064a\u0649]/gu, '\u06cc')
    .replace(/\u0643/gu, '\u06a9')
    .normalize('NFC');
}

export function splitArticle(frontText: string) {
  const match = /^(?:(il|lo|la|i|gli|le|un|uno|una)\s+|(l['\u2019]|un['\u2019])\s*)(.+)$/iu.exec(
    frontText.trim(),
  );
  return match
    ? { article: match[1] ?? match[2], frontText: match[3]! }
    : { article: null, frontText };
}

export function vocabularyKey(card: Pick<Card, 'frontText' | 'meaning'>, language: string) {
  const tag = language.toLowerCase();
  const front = normalizeWord(card.frontText);
  const word = tag.startsWith('it') || tag.startsWith('en') ? splitArticle(front).frontText : front;
  return JSON.stringify([tag, word, normalizeWord(card.meaning)]);
}

export function formattedFront(card: Pick<Card, 'article' | 'frontText'>) {
  return card.article
    ? card.article + (/[\u2019']$/.test(card.article) ? '' : ' ') + card.frontText
    : card.frontText;
}
