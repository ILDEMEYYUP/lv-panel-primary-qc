import { IxContent, IxContentHeader, IxTypography } from '@siemens/ix-react';
import { useNavigate, useParams } from 'react-router';
import { PageBreadcrumb } from '../components/PageBreadcrumb.jsx';
import { ReportButtons, ReportOutcome, useReportDownload } from '../components/ReportDownload.jsx';
import { orderPath } from '../lib/routes.js';

// The report screen only produces files: the primary list as PDF (Excel follows), from the same model.
export function ReportPage() {
  const { orderNo } = useParams();
  const navigate = useNavigate();
  const report = useReportDownload();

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
      <ReportButtons orderNo={orderNo} report={report} />
      <ReportOutcome outcome={report.outcome} onClose={report.clearOutcome} />
      <IxTypography format="body-sm" textColor="secondary">
        Excel çıktısı sonraki adımda eklenecek.
      </IxTypography>
    </IxContent>
  );
}
