/**
 * Escala da avaliação do atendimento: 1 (péssimo) a 5 (ótimo).
 * Sem React nem CSS, para quem só precisa do nome da nota (linha do tempo,
 * exportações). O desenho das carinhas está em RatingFaces.tsx.
 */
export const RATING_LEVELS = [
  { value: 1, label: 'Péssimo' },
  { value: 2, label: 'Ruim' },
  { value: 3, label: 'Regular' },
  { value: 4, label: 'Bom' },
  { value: 5, label: 'Ótimo' },
] as const;

export type RatingValue = (typeof RATING_LEVELS)[number]['value'];

/** Nota válida (1 a 5) ou null; aceita string vinda do banco. */
export const toRating = (raw: unknown): RatingValue | null => {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Math.round(Number(raw));
  return n >= 1 && n <= 5 ? (n as RatingValue) : null;
};

export const ratingLabel = (raw: unknown): string | null => {
  const value = toRating(raw);
  return value ? RATING_LEVELS[value - 1].label : null;
};
