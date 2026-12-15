import { IxButton, IxMessageBar, showToast } from '@siemens/ix-react';
import { iconPdfDocument, iconXlsDocument } from '@siemens/ix-icons/icons';
import { useState } from 'react';
import { downloadReportPdf } from '../api/reports.js';
import { errorText } from '../lib/labels.js';

// Downloading an order's primary list, shared by the start page, the order page and the report page.
// The report is never blocked: blank report fields and photos still waiting for review are reported after
// the download, because they show up as blank cells in the file.
export function useReportDownload() {
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState(null);

  async function downloadPdf(orderNo) {
    setBusy(true);
    setOutcome(null);
    try {
      const { incompleteDevices, pendingImages } = await downloadReportPdf(orderNo);
      if (incompleteDevices > 0 || pendingImages > 0) {
        setOutcome({ type: 'warning', text: incompleteText(orderNo, incompleteDevices, pendingImages) });
      } else {
        showToast({ type: 'success', title: 'Rapor indirildi', message: `Sipariş ${orderNo} primer listesi (PDF)` });
      }
    } catch (err) {
      setOutcome({ type: 'danger', text: `Rapor alınamadı: ${errorText(err)}` });
    } finally {
      setBusy(false);
    }
  }

  return { busy, outcome, downloadPdf, clearOutcome: () => setOutcome(null) };
}

function incompleteText(orderNo, incompleteDevices, pendingImages) {
  const gaps = [
    incompleteDevices > 0 && `${incompleteDevices} cihazda rapor alanı boş`,
    pendingImages > 0 && `${pendingImages} fotoğraf onay bekliyor`,
  ].filter(Boolean);
  return `Sipariş ${orderNo} raporu indirildi; ${gaps.join(', ')}. Bu değerler raporda boş görünür.`;
}

export function ReportOutcome({ outcome, onClose }) {
  if (!outcome) return null;
  return (
    <IxMessageBar type={outcome.type} className="page-message" onClosedChange={onClose}>
      {outcome.text}
    </IxMessageBar>
  );
}

// The two file buttons; Excel stays disabled until its renderer exists.
export function ReportButtons({ orderNo, report }) {
  return (
    <div className="report-actions">
      <IxButton icon={iconPdfDocument} disabled={!orderNo} loading={report.busy} onClick={() => report.downloadPdf(orderNo)}>
        PDF indir
      </IxButton>
      <IxButton icon={iconXlsDocument} variant="secondary" disabled>
        Excel indir
      </IxButton>
    </div>
  );
}
