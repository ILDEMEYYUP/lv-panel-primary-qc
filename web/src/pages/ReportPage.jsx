import { IxButton, IxContent, IxContentHeader, IxTypography } from '@siemens/ix-react';
import { iconPdfDocument, iconXlsDocument } from '@siemens/ix-icons/icons';
import { useNavigate, useParams } from 'react-router';
import { PageBreadcrumb } from '../components/PageBreadcrumb.jsx';
import { orderPath } from '../lib/routes.js';

// The report screen only produces files: the primary list as Excel or PDF, from the same model.
// The buttons stay disabled until the report service exists.
export function ReportPage() {
  const { orderNo } = useParams();
  const navigate = useNavigate();

  return (
    <IxContent>
      <div slot="header">
        <PageBreadcrumb
          items={[
            { label: 'Siparişler', to: '/orders' },
            { label: `Sipariş ${orderNo}`, to: orderPath(orderNo) },
            { label: 'Rapor' },
          ]}
        />
        <IxContentHeader
          hasBackButton
          onBackButtonClick={() => navigate(orderPath(orderNo))}
          headerTitle={`Sipariş ${orderNo}`}
          headerSubtitle="Primer liste raporu"
        />
      </div>
      <div className="report-actions">
        <IxButton icon={iconXlsDocument} disabled>
          Excel indir
        </IxButton>
        <IxButton icon={iconPdfDocument} variant="secondary" disabled>
          PDF indir
        </IxButton>
      </div>
      <IxTypography format="body-sm" textColor="secondary">
        Rapor üretimi henüz eklenmedi; butonlar o zaman açılacak.
      </IxTypography>
    </IxContent>
  );
}
