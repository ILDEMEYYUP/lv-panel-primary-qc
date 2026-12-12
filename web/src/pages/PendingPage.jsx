import { IxContent, IxContentHeader } from '@siemens/ix-react';
import { NotAvailable } from '../components/NotAvailable.jsx';

export function PendingPage() {
  return (
    <IxContent>
      <IxContentHeader slot="header" headerTitle="Onay bekleyenler" />
      <NotAvailable
        header="Onay kuyruğu henüz hazır değil"
        description="Onay servisi eklendiğinde, yarım kalan kayıtlar tüm siparişlerden en yenisi üstte olacak şekilde burada listelenecek."
      />
    </IxContent>
  );
}
