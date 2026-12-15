import '../../styles/RatingFaces.css';
import { RATING_LEVELS, toRating, type RatingValue } from './ratingScale';

export { RATING_LEVELS, ratingLabel, toRating, type RatingValue } from './ratingScale';

/**
 * Avaliação do atendimento em carinhas, de 1 (péssimo) a 5 (ótimo).
 *
 * A nota continua sendo um número de 1 a 5 no banco; as carinhas só mudam
 * como ela é pedida e mostrada. Cada carinha tem forma própria e vem sempre
 * com o nome escrito, para não depender só da cor.
 */

/** O desenho da carinha. Decorativo: quem usa escreve o nome ao lado. */
export function RatingFace({ value, className = '' }: { value: number; className?: string }) {
  const level = toRating(value) ?? 3;
  return (
    <svg
      className={`rf-face rf--${level} ${className}`}
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <circle className="rf-face__ring" cx="24" cy="24" r="21" />
      {level === 1 && (
        <>
          <path className="rf-face__line" d="M13.5 14.5l6 6M19.5 14.5l-6 6M28.5 14.5l6 6M34.5 14.5l-6 6" />
          <path className="rf-face__fill" d="M15.5 36c0-5.2 3.8-8.8 8.5-8.8s8.5 3.6 8.5 8.8z" />
        </>
      )}
      {level >= 2 && level <= 4 && (
        <>
          <circle className="rf-face__fill" cx="17.5" cy="19" r="2.9" />
          <circle className="rf-face__fill" cx="30.5" cy="19" r="2.9" />
        </>
      )}
      {level === 2 && <path className="rf-face__line" d="M16 34.5c2-3.4 5-5.1 8-5.1s6 1.7 8 5.1" />}
      {level === 3 && <path className="rf-face__line" d="M17 31.5h14" />}
      {level === 4 && <path className="rf-face__line" d="M16 29c2 3.6 5 5.4 8 5.4s6-1.8 8-5.4" />}
      {level === 5 && (
        <>
          <path className="rf-face__line" d="M13.5 20.5c1.2-2.6 2.8-3.9 4.5-3.9s3.3 1.3 4.5 3.9M25.5 20.5c1.2-2.6 2.8-3.9 4.5-3.9s3.3 1.3 4.5 3.9" />
          <path className="rf-face__fill" d="M14.5 27h19c0 6.1-4.3 10.2-9.5 10.2s-9.5-4.1-9.5-10.2z" />
        </>
      )}
    </svg>
  );
}

interface PickerProps {
  name: string;
  value: number | null;
  onChange: (value: RatingValue) => void;
  /** Lido por leitores de tela como o título do grupo. */
  legend: string;
  disabled?: boolean;
}

/**
 * Cinco carinhas lado a lado para escolher a nota. Usa rádios de verdade:
 * as setas do teclado trocam a escolha e o leitor de tela anuncia o nome.
 */
export function RatingFacePicker({ name, value, onChange, legend, disabled }: PickerProps) {
  return (
    <fieldset className={`rf-picker ${value ? 'has-pick' : ''}`} disabled={disabled}>
      <legend className="rf-sr">{legend}</legend>
      <div className="rf-picker__row">
        {RATING_LEVELS.map((level) => {
          const picked = value === level.value;
          return (
            <label key={level.value} className={`rf-opt rf--${level.value} ${picked ? 'is-picked' : ''}`}>
              <input
                type="radio"
                className="rf-opt__input"
                name={name}
                value={level.value}
                checked={picked}
                onChange={() => onChange(level.value)}
              />
              <span className="rf-opt__face">
                <RatingFace value={level.value} />
              </span>
              <span className="rf-opt__label">{level.label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

interface BadgeProps {
  value: unknown;
  size?: 'sm' | 'md' | 'lg';
  /** Texto pequeno acima do nome, ex.: "Sua avaliação". */
  caption?: string;
  /** Mostra "5 de 5" junto do nome. */
  showScale?: boolean;
  className?: string;
}

/** Uma nota já dada: a carinha e o nome dela. */
export function RatingBadge({ value, size = 'md', caption, showScale = false, className = '' }: BadgeProps) {
  const rating = toRating(value);
  if (!rating) return null;
  const label = RATING_LEVELS[rating - 1].label;
  return (
    <span className={`rf-badge rf-badge--${size} rf--${rating} ${className}`}>
      <RatingFace value={rating} />
      <span className="rf-badge__text">
        {caption && <small className="rf-badge__caption">{caption}</small>}
        <strong>{label}</strong>
        {showScale && <span className="rf-badge__scale">{rating} de 5</span>}
      </span>
    </span>
  );
}

/** As cinco carinhas pequenas em fila: um convite para avaliar. */
export function RatingFaceStrip({ className = '' }: { className?: string }) {
  return (
    <span className={`rf-strip ${className}`} aria-hidden="true">
      {RATING_LEVELS.map((level) => (
        <RatingFace key={level.value} value={level.value} />
      ))}
    </span>
  );
}
