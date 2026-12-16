import { IxButton, IxMessageBar, showToast } from '@siemens/ix-react';
import { iconPdfDocument, iconXlsDocument } from '@siemens/ix-icons/icons';
import { useState } from 'react';
import { downloadReport } from '../api/reports.js';
import { errorText } from '../lib/labels.js';

// Downloading an order's primary list, shared by the start page, the order page and the report page.
// The report is never blocked: blank report fields and photos still waiting for review are reported after
// the download, because they show up as blank cells in the file.
const FORMAT_NAMES = { pdf: 'PDF', xlsx: 'Excel' };

export function useReportDownload() {
  // The format being downloaded, so only its button spins; one download at a time.
  const [busyFormat, setBusyFormat] = useState(null);
  const [outcome, setOutcome] = useState(null);

  async function download(orderNo, format) {
    if (busyFormat) return;
    setBusyFormat(format);
    setOutcome(null);
    try {
      const { incompleteDevices, pendingImages } = await downloadReport(orderNo, format);
      if (incompleteDevices > 0 || pendingImages > 0) {
        setOutcome({ type: 'warning', text: incompleteText(orderNo, incompleteDevices, pendingImages) });
      } else {
        const message = `Sipariş ${orderNo} primer listesi (${FORMAT_NAMES[format]})`;
        showToast({ type: 'success', title: 'Rapor indirildi', message });
      }
    } catch (err) {
      setOutcome({ type: 'danger', text: `Rapor alınamadı: ${errorText(err)}` });
    } finally {
      setBusyFormat(null);
    }
  }

  return { busyFormat, outcome, download, clearOutcome: () => setOutcome(null) };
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

// The two file buttons, both drawn from the same report model.
export function ReportButtons({ orderNo, report }) {
  const button = (format, icon, label, variant) => (
    <IxButton
      icon={icon}
      variant={variant}
      disabled={!orderNo || (report.busyFormat && report.busyFormat !== format)}
      loading={report.busyFormat === format}
      onClick={() => report.download(orderNo, format)}
    >
      {label}
    </IxButton>
  );
  return (
    <div className="report-actions">
      {button('pdf', iconPdfDocument, 'PDF indir', 'primary')}
      {button('xlsx', iconXlsDocument, 'Excel indir', 'secondary')}
    </div>
  );
}
