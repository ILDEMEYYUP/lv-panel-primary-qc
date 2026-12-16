import {
  IxActionCard,
  IxButton,
  IxCard,
  IxCardContent,
  IxContent,
  IxContentHeader,
  IxEventList,
  IxEventListItem,
  IxIcon,
  IxProgressIndicator,
  IxSelect,
  IxSelectItem,
  IxTypography,
} from '@siemens/ix-react';
import { iconHourglass, iconList, iconReportText, iconUpload } from '@siemens/ix-icons/icons';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { getActivity } from '../api/activity.js';
import { getPendingCount } from '../api/images.js';
import { listOrders } from '../api/orders.js';
import { ReportButtons, ReportOutcome, useReportDownload } from '../components/ReportDownload.jsx';
import { activityColor, activityTarget, activityText, activityTime, orderCounts, orderProgress } from '../lib/activity.js';
import { errorText } from '../lib/labels.js';
import { orderPath, panelPath } from '../lib/routes.js';
import { loadLastPanel } from '../lib/storage.js';

const ONGOING_LIMIT = 5;
const ACTIVITY_LIMIT = 8;

// The start page: the four things the application is for, "Görsel yükle" first and largest, then the orders still
// open and what happened lately. "Rapor al" opens an order choice and the report files right here.
// Counts, lists and events are only read; a failed read leaves that part out and the cards still work.
export function HomePage() {
  const navigate = useNavigate();
  const lastPanel = loadLastPanel();
  const [pendingCount, setPendingCount] = useState(null);
  const [orders, setOrders] = useState(null);
  const [activity, setActivity] = useState([]);
  const [reportOpen, setReportOpen] = useState(false);
  const [ordersError, setOrdersError] = useState(null);
  const [reportOrderNo, setReportOrderNo] = useState(lastPanel?.orderNo ?? '');
  const report = useReportDownload();

  useEffect(() => {
    getPendingCount()
      .then(({ count }) => setPendingCount(count))
      .catch(() => setPendingCount(null));
    listOrders()
      .then((list) => {
        setOrders(list);
        // The last worked order is preselected for the report only while it still exists.
        setReportOrderNo((current) => (list.some((o) => o.orderNo === current) ? current : ''));
      })
      .catch((err) => setOrdersError(`Siparişler alınamadı: ${errorText(err)}`));
    getActivity({ limit: ACTIVITY_LIMIT })
      .then(setActivity)
      .catch(() => setActivity([]));
  }, []);

  const open = orders?.filter((o) => o.status !== 'completed') ?? [];
  const ongoing = open.slice(0, ONGOING_LIMIT);

  // Cards are opened with a native click and keys, like the other ix items inside ix-application.
  const cardProps = (onOpen) => ({
    clickable: true,
    tabIndex: 0,
    onClick: onOpen,
    onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen()),
  });
  const openUpload = () => navigate(lastPanel ? panelPath(lastPanel) : '/orders');

  return (
    <IxContent>
      <IxContentHeader slot="header" headerTitle="Pano Kalite Kontrol" headerSubtitle="Ne yapmak istiyorsun?" />

      <div className="home-cards">
        <IxCard className="home-primary" variant="accent" {...cardProps(openUpload)}>
          <IxCardContent>
            <IxIcon name={iconUpload} size="32" />
            <IxTypography format="h3">Görsel yükle</IxTypography>
            <IxTypography format="body">
              {lastPanel
                ? `Son çalışılan pano: Sipariş ${lastPanel.orderNo} · Pano ${lastPanel.panelNo}`
                : 'Kesici fotoğraflarını yükle ve okut. Önce siparişten bir pano seç.'}
            </IxTypography>
            <IxButton className="home-primary-action" variant="secondary" tabIndex={-1}>
              {lastPanel ? 'Panoya devam et' : 'Pano seç'}
            </IxButton>
          </IxCardContent>
        </IxCard>
        <IxActionCard
          icon={iconList}
          heading="Siparişler"
          subheading={orders ? `${open.length} aktif sipariş` : 'Siparişleri gör, ara, yeni sipariş ekle'}
          {...cardProps(() => navigate('/orders'))}
        />
        <IxActionCard
          icon={iconHourglass}
          heading="Onaylama"
          variant={pendingCount > 0 ? 'warning' : undefined}
          subheading={pendingCount == null ? 'Okunan fotoğrafları onayla' : `${pendingCount} fotoğraf onay bekliyor`}
          {...cardProps(() => navigate('/pending'))}
        />
        <IxActionCard
          icon={iconReportText}
          heading="Rapor al"
          subheading="PDF veya Excel"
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
        </section>
      )}

      {(ongoing.length > 0 || activity.length > 0) && (
        <div className={`home-lower${ongoing.length === 0 || activity.length === 0 ? ' single' : ''}`}>
          {/* Every order completed: nothing to continue, the section is left out. */}
          {ongoing.length > 0 && (
            <section className="home-section">
              <IxTypography format="h4">Devam eden siparişler</IxTypography>
              {ongoing.map((order) => (
                <OngoingOrder key={order.orderNo} order={order} onOpen={() => navigate(orderPath(order.orderNo))} />
              ))}
              {open.length > ongoing.length && (
                <IxButton variant="tertiary" className="home-more" onClick={() => navigate('/orders')}>
                  Tüm siparişler ({open.length} devam ediyor)
                </IxButton>
              )}
            </section>
          )}
          {activity.length > 0 && (
            <section className="home-section">
              <IxTypography format="h4">Son işlemler</IxTypography>
              <IxEventList chevron>
                {activity.map((event, index) => (
                  <IxEventListItem
                    key={`${event.type}-${event.at}-${index}`}
                    itemColor={activityColor(event)}
                    aria-label={`${activityText(event)} — ${activityTarget(event)}`}
                    // Native click, like the cards: ix item events are not relied on inside ix-application.
                    onClick={() =>
                      navigate(panelPath({ orderNo: event.orderNo, panelNo: event.panelNo, imageId: event.imageId ?? undefined }))
                    }
                  >
                    <div className="activity-item">
                      <IxTypography format="body-sm" textColor="secondary" className="activity-time">
                        {activityTime(event.at)}
                      </IxTypography>
                      <IxTypography format="body">{activityText(event)}</IxTypography>
                    </div>
                  </IxEventListItem>
                ))}
              </IxEventList>
            </section>
          )}
        </div>
      )}
    </IxContent>
  );
}

// An order still in progress: its numbers, what it holds, and how many of its panels are done.
function OngoingOrder({ order, onOpen }) {
  const progress = orderProgress(order);
  return (
    <IxCard
      className="ongoing-order"
      clickable
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen())}
    >
      <IxCardContent>
        <div className="ongoing-order-row">
          <div className="ongoing-order-name">
            <span className="code">{order.orderNo}</span>
            <IxTypography format="body-sm" textColor="secondary">
              {order.customer}
            </IxTypography>
          </div>
          <IxTypography format="body-sm">{orderCounts(order)}</IxTypography>
          <div className="ongoing-order-progress">
            <IxProgressIndicator
              type="linear"
              size="sm"
              min={0}
              max={100}
              value={progress}
              status={progress === 100 ? 'success' : 'base'}
              aria-label={`${order.completedPanelCount} / ${order.panelCount} pano tamamlandı`}
            />
            <IxTypography format="body-sm-sbold" className="ongoing-order-percent">
              %{progress}
            </IxTypography>
          </div>
        </div>
      </IxCardContent>
    </IxCard>
  );
}
