import { IxButton, IxContent, IxContentHeader } from '@siemens/ix-react';
import { iconPdfDocument, iconXlsDocument } from '@siemens/ix-icons/icons';
import { useParams } from 'react-router';
import { NotAvailable } from '../components/NotAvailable.jsx';

export function ReportPage() {
  const { orderNo } = useParams();

  return (
    <IxContent>
      <IxContentHeader slot="header" headerSubtitle="Primer liste önizleme" headerTitle={`Sipariş ${orderNo}`}>
        <IxButton icon={iconXlsDocument} disabled>
          Excel indir
        </IxButton>
        <IxButton icon={iconPdfDocument} variant="secondary" disabled>
          PDF indir
        </IxButton>
      </IxContentHeader>
      <NotAvailable
        header="Rapor henüz hazır değil"
        description="Rapor servisi eklendiğinde primer liste burada basılı düzeniyle önizlenecek; Excel ve PDF aynı modelden indirilecek."
      />
    </IxContent>
  );
}
