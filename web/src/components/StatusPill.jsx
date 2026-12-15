import { IxPill } from '@siemens/ix-react';

// Mirrors images.status on the server: uploaded → extracted → reviewed.
export const IMAGE_STATUS_LABELS = {
  uploaded: { variant: 'neutral', text: 'yüklendi' },
  extracted: { variant: 'warning', text: 'okundu · onay bekliyor' },
  reviewed: { variant: 'success', text: 'onaylandı' },
};

export function StatusPill({ status }) {
  const pill = IMAGE_STATUS_LABELS[status] ?? IMAGE_STATUS_LABELS.uploaded;
  return <IxPill variant={pill.variant}>{pill.text}</IxPill>;
}
