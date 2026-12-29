import type { CardReviewState } from './review';

const labels = {
  new: ['New', 'جدید'],
  learning: ['Learning', 'در حال یادگیری'],
  difficult: ['Difficult', 'دشوار'],
  learned: ['Learned', 'یادگرفته‌شده'],
} as const;

export function learningStatus(state: CardReviewState): keyof typeof labels {
  if (!state.totalReviews) return 'new';
  if (state.schedulerState?.schedulerId === 'sm2') {
    if (state.schedulerState.key === 'review') return 'learned';
    return state.consecutiveSuccesses === 0 ? 'difficult' : 'learning';
  }
  if (state.box === 5) return 'learned';
  return state.box === 1 && state.consecutiveSuccesses === 0 ? 'difficult' : 'learning';
}

export function learningSections(states: readonly CardReviewState[]) {
  const counts = { new: 0, learning: 0, difficult: 0, learned: 0 };
  for (const state of states) {
    const status = learningStatus(state);
    counts[status]++;
    if (status === 'difficult') counts.learning++;
  }
  return (Object.keys(labels) as (keyof typeof labels)[]).map((key) => ({
    key,
    label: labels[key][0],
    localizedLabels: { en: labels[key][0], fa: labels[key][1] },
    count: counts[key],
  }));
}
