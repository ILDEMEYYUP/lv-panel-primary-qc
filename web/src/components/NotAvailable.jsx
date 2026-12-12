import { IxEmptyState } from '@siemens/ix-react';
import { iconHourglass } from '@siemens/ix-icons/icons';

// Placeholder for screens whose API does not exist yet. No mock data is shown, so nothing
// on screen can be mistaken for real records.
export function NotAvailable({ header, description }) {
  return (
    <div className="not-available">
      <IxEmptyState icon={iconHourglass} header={header} description={description} />
    </div>
  );
}
