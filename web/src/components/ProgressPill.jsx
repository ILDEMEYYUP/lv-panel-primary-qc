import { IxPill } from '@siemens/ix-react';

// Progress of an order or panel as the API reports it. Pending images take precedence: that is
// the work still waiting for the operator.
export function ProgressPill({ status, pendingCount = 0, isEmpty = false }) {
  if (pendingCount > 0) return <IxPill variant="warning">{pendingCount} onay bekliyor</IxPill>;
  if (isEmpty) return <IxPill variant="neutral">primer cihaz yok</IxPill>;
  if (status === 'completed') return <IxPill variant="success">tamamlandı</IxPill>;
  if (status === 'not_started') return <IxPill variant="neutral">başlanmadı</IxPill>;
  return <IxPill variant="information">devam ediyor</IxPill>;
}
