import {
  IxActionCard,
  IxContent,
  IxContentHeader,
  IxSelect,
  IxSelectItem,
  IxTypography,
} from '@siemens/ix-react';
import { iconHourglass, iconList, iconReportText, iconUpload } from '@siemens/ix-icons/icons';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { getPendingCount } from '../api/images.js';
import { listOrders } from '../api/orders.js';
import { ReportButtons, ReportOutcome, useReportDownload } from '../components/ReportDownload.jsx';
import { errorText } from '../lib/labels.js';
import { panelPath } from '../lib/routes.js';
import { loadLastPanel } from '../lib/storage.js';

// The start page: the four things the application is for, one card each. Each card leads to the screen
// that does it; "Rapor al" opens an order choice and the report files right here.
export function HomePage() {
  const navigate = useNavigate();
  const lastPanel = loadLastPanel();
  const [pendingCount, setPendingCount] = useState(null);
  const [reportOpen, setReportOpen] = useState(false);
  // Orders to choose from for the report; read when the report card is first opened.
  const [orders, setOrders] = useState(null);
  const [ordersError, setOrdersError] = useState(null);
  const [reportOrderNo, setReportOrderNo] = useState(lastPanel?.orderNo ?? '');
  const report = useReportDownload();

  useEffect(() => {
    if (!reportOpen || orders) return;
    listOrders()
      .then((list) => {
        setOrders(list);
        // The last worked order is preselected only while it still exists.
        setReportOrderNo((current) => (list.some((o) => o.orderNo === current) ? current : ''));
      })
      .catch((err) => setOrdersError(`Siparişler alınamadı: ${errorText(err)}`));
  }, [reportOpen, orders]);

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
          subheading="Bir sipariş seç, primer listesini PDF olarak indir."
          selected={reportOpen}
          aria-expanded={reportOpen}
          {...cardProps(() => setReportOpen((current) => !current))}
        />
      </div>

      {reportOpen && (
        <section className="home-report">
          <IxTypography format="h5">Rapor al</IxTypography>
          <ReportOutcome outcome={ordersError && { type: 'danger', text: ordersError }} onClose={() => setOrdersError(null)} />
          <IxSelect
            className="report-order-select"
            label="Sipariş"
            placeholder={orders ? 'Sipariş no veya müşteri yaz' : 'Siparişler yükleniyor…'}
            value={reportOrderNo}
            disabled={!orders}
            onValueChange={(e) => {
              setReportOrderNo(e.detail ?? '');
              report.clearOutcome();
            }}
          >
            {(orders ?? []).map((order) => (
              <IxSelectItem
                key={order.orderNo}
                value={order.orderNo}
                label={[order.orderNo, order.customer].filter(Boolean).join(' · ')}
              />
            ))}
          </IxSelect>
          <ReportButtons orderNo={reportOrderNo} report={report} />
          <ReportOutcome outcome={report.outcome} onClose={report.clearOutcome} />
          <IxTypography format="body-sm" textColor="secondary">
            Excel çıktısı sonraki adımda eklenecek.
          </IxTypography>
        </section>
      )}
    </IxContent>
  );
}
