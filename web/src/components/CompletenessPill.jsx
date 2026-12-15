import { IxPill } from '@siemens/ix-react';
import { fieldLabel } from '../lib/labels.js';

// "eksik" while a field the PL report needs is empty (deviceTypes.js: reportRequired), with the empty fields
// on hover; nothing for a type whose report fields are not known (complete: null).
export function CompletenessPill({ device }) {
  if (device.complete == null) return null;
  return device.complete ? (
    <IxPill variant="success">tamam</IxPill>
  ) : (
    <IxPill
      variant="warning"
      className="hint-pill"
      tooltipText={`Boş alanlar: ${device.missingFields.map((k) => fieldLabel(k)).join(', ')}`}
    >
      eksik
    </IxPill>
  );
}
