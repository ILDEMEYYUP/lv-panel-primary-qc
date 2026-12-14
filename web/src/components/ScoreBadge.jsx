import { IxPill } from '@siemens/ix-react';
import { scoreLevel } from '../lib/score.js';

const VARIANTS = { success: 'success', warning: 'warning', danger: 'danger', none: 'neutral' };

export function ScoreBadge({ score }) {
  const level = scoreLevel(score);
  return (
    <IxPill
      className="score-badge"
      variant={VARIANTS[level]}
      tooltipText={level === 'none' ? 'Güven skoru yok' : `Güven skoru: ${score}`}
    >
      {level === 'none' ? '—' : score}
    </IxPill>
  );
}
