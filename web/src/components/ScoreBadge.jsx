import { IxPill } from '@siemens/ix-react';
import { scoreLevel } from '../lib/score.js';

const VARIANTS = { success: 'success', warning: 'warning', danger: 'danger', none: 'neutral' };

export function ScoreBadge({ confidence }) {
  const level = scoreLevel(confidence);
  return (
    <IxPill
      className="score-badge"
      variant={VARIANTS[level]}
      tooltipText={level === 'none' ? 'Güven skoru yok' : `Güven skoru: ${Math.round(confidence)}`}
    >
      {level === 'none' ? '—' : Math.round(confidence)}
    </IxPill>
  );
}
