import { IxActionCard, IxButton, IxContent, IxContentHeader, IxTypography } from '@siemens/ix-react';
import {
  iconHourglass,
  iconList,
  iconPdfDocument,
  iconReportText,
  iconUpload,
  iconXlsDocument,
} from '@siemens/ix-icons/icons';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { getPendingCount } from '../api/images.js';
import { panelPath } from '../lib/routes.js';
import { loadLastPanel } from '../lib/storage.js';

// The start page: the four things the application is for, one card each. Each card leads to the screen
// that does it; "Rapor al" offers Excel and PDF, which stay disabled until the report service exists.
export function HomePage() {
  const navigate = useNavigate();
  const lastPanel = loadLastPanel();
  const [pendingCount, setPendingCount] = useState(null);
  const [reportOpen, setReportOpen] = useState(false);

  // A failed count only leaves the card without its number.
  useEffect(() => {
    getPendingCount()
      .then(({ count }) => setPendingCount(count))
      .catch(() => setPendingCount(null));
  }, []);

  // Cards are opened with a native click and keys, like the other ix items inside ix-application.
  const cardProps = (onOpen) => ({
    clickable: true,
    tabIndex: 0,
    onClick: onOpen,
    onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen()),
  });

  return (
    <IxContent>
      <IxContentHeader slot="header" headerTitle="Pano Kalite Kontrol" headerSubtitle="Ne yapmak istiyorsun?" />

      <div className="home-cards">
        <IxActionCard
          icon={iconUpload}
          heading="Görsel yükle"
          subheading={
            lastPanel
              ? `Son çalışılan panoya devam et: Sipariş ${lastPanel.orderNo} · Pano ${lastPanel.panelNo}`
              : 'Kesici fotoğraflarını yükle ve okut. Önce siparişten bir pano seç.'
          }
          {...cardProps(() => navigate(lastPanel ? panelPath(lastPanel) : '/orders'))}
        />
        <IxActionCard
          icon={iconList}
          heading="Siparişleri görüntüle / ara"
          subheading="Siparişleri ve panolarını gör, sipariş no veya müşteriyle ara, yeni sipariş ekle."
          {...cardProps(() => navigate('/orders'))}
        />
        <IxActionCard
          icon={iconHourglass}
          heading="Onaylama yap"
          subheading={
            pendingCount == null
              ? 'Okunan fotoğrafları kontrol et ve onayla.'
              : pendingCount > 0
                ? `${pendingCount} fotoğraf onay bekliyor.`
                : 'Onay bekleyen fotoğraf yok.'
          }
          {...cardProps(() => navigate('/pending'))}
        />
        <IxActionCard
          icon={iconReportText}
          heading="Rapor al"
          subheading="Primer listeyi Excel veya PDF olarak indir."
          selected={reportOpen}
          aria-expanded={reportOpen}
          {...cardProps(() => setReportOpen((current) => !current))}
        />
      </div>

      {reportOpen && (
        <section className="home-report">
          <IxTypography format="h5">Rapor biçimi</IxTypography>
          <div className="report-actions">
            <IxButton icon={iconXlsDocument} disabled>
              Excel
            </IxButton>
            <IxButton icon={iconPdfDocument} variant="secondary" disabled>
              PDF
            </IxButton>
          </div>
          <IxTypography format="body-sm" textColor="secondary">
            Rapor üretimi henüz eklenmedi; seçenekler o zaman açılacak.
          </IxTypography>
        </section>
      )}
    </IxContent>
  );
}
