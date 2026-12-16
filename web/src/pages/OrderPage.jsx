import {
  IxButton,
  IxCard,
  IxCheckbox,
  IxCardContent,
  IxContent,
  IxContentHeader,
  IxEmptyState,
  IxInput,
  IxMessageBar,
  IxSpinner,
  IxTabItem,
  IxTabs,
  IxTypography,
  showToast,
} from '@siemens/ix-react';
import { iconPdfDocument, iconPlus, iconSearch, iconXlsDocument } from '@siemens/ix-icons/icons';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { createPanel, getOrder, listPanels, setPanelEmpty } from '../api/orders.js';
import { OrderDevices } from '../components/OrderDevices.jsx';
import { PageBreadcrumb } from '../components/PageBreadcrumb.jsx';
import { ProgressPill } from '../components/ProgressPill.jsx';
import { ReportOutcome, useReportDownload } from '../components/ReportDownload.jsx';
import { errorText, fieldErrorText } from '../lib/labels.js';
import { panelPath } from '../lib/routes.js';

// The panels of one order; choosing a panel opens its workspace. "Cihazlar" lists every panel with its
// devices instead (?view=devices, so going back from a panel returns to it).
export function OrderPage() {
  const { orderNo } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get('view') === 'devices' ? 'devices' : 'panels';
  const [order, setOrder] = useState(null);
  const [panels, setPanels] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState(null);
  // "Rapor (PDF)" and "Rapor (Excel)" produce this order's report directly.
  const report = useReportDownload();
  // The panel whose "primer cihaz yok" mark is being saved.
  const [markingPanel, setMarkingPanel] = useState(null);

  // "Primer cihaz yok": the panel has nothing for the PL; the report prints the notice row for it.
  async function markEmpty(panel, isEmpty) {
    setMarkingPanel(panel.id);
    try {
      const updated = await setPanelEmpty(orderNo, panel.panelNo, isEmpty);
      setPanels((current) => current.map((p) => (p.id === updated.id ? updated : p)));
    } catch (err) {
      showToast({ type: 'error', title: `Pano ${panel.panelNo} işaretlenemedi`, message: errorText(err) });
    } finally {
      setMarkingPanel(null);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setOrder(null);
    setPanels(null);
    setNotFound(false);
    Promise.all([getOrder(orderNo), listPanels(orderNo)])
      .then(([o, p]) => {
        if (cancelled) return;
        setOrder(o);
        setPanels(p);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 404) setNotFound(true);
        else setError(`Sipariş alınamadı: ${errorText(err)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [orderNo]);

  const subtitle = order ? [order.customer, order.cubicleType].filter(Boolean).join(' · ') : undefined;

  return (
    <IxContent>
      <div slot="header">
        <PageBreadcrumb items={[{ label: 'Siparişler', to: '/orders' }, { label: `Sipariş ${orderNo}` }]} />
        <IxContentHeader
          hasBackButton
          onBackButtonClick={() => navigate('/orders')}
          headerTitle={`Sipariş ${orderNo}`}
          headerSubtitle={subtitle || undefined}
        >
          {order && (
            <>
              <IxButton
                variant="secondary"
                icon={iconPdfDocument}
                loading={report.busyFormat === 'pdf'}
                disabled={report.busyFormat === 'xlsx'}
                onClick={() => report.download(orderNo, 'pdf')}
              >
                Rapor (PDF)
              </IxButton>
              <IxButton
                variant="secondary"
                icon={iconXlsDocument}
                loading={report.busyFormat === 'xlsx'}
                disabled={report.busyFormat === 'pdf'}
                onClick={() => report.download(orderNo, 'xlsx')}
              >
                Rapor (Excel)
              </IxButton>
            </>
          )}
        </IxContentHeader>
      </div>

      <ReportOutcome outcome={report.outcome} onClose={report.clearOutcome} />
      {error && (
        <IxMessageBar type="danger" className="page-message" onClosedChange={() => setError(null)}>
          {error}
        </IxMessageBar>
      )}

      {notFound ? (
        <IxEmptyState
          icon={iconSearch}
          header="Sipariş bulunamadı"
          description={`Sipariş ${orderNo} kayıtlı değil. Siparişler ekranındaki "Yeni sipariş" ile eklenir.`}
        />
      ) : panels === null ? (
        !error && (
          <div className="loading">
            <IxSpinner />
          </div>
        )
      ) : (
        <>
          <IxTabs
            className="order-tabs"
            activeTabKey={view}
            onTabChange={(e) => setSearchParams(e.detail === 'devices' ? { view: 'devices' } : {}, { replace: true })}
          >
            <IxTabItem tabKey="panels">Panolar</IxTabItem>
            <IxTabItem tabKey="devices">Cihazlar</IxTabItem>
          </IxTabs>
          {view === 'devices' ? (
            <OrderDevices orderNo={orderNo} />
          ) : (
            <>
              {panels.length === 0 && (
                <IxEmptyState
                  className="empty-state"
                  layout="compact"
                  icon={iconPlus}
                  header="Bu siparişte henüz pano yok"
                  description="Panoları aşağıdan PL sırasıyla ekle."
                />
              )}
              <div className="table-wrap" hidden={panels.length === 0}>
                <table className="ix-table data-table">
                  <thead>
                    <tr>
                      <th>Pano no</th>
                      <th>Cihaz</th>
                      <th className="num">Fotoğraf</th>
                      <th>Durum</th>
                      <th>Primer cihaz</th>
                    </tr>
                  </thead>
                  <tbody>
                    {panels.map((panel) => {
                      const to = panelPath({ orderNo, panelNo: panel.panelNo });
                      return (
                        <tr key={panel.id} className="clickable" onClick={() => navigate(to)}>
                          <td>
                            <Link className="code-link" to={to} onClick={(e) => e.stopPropagation()}>
                              {panel.panelNo}
                            </Link>
                          </td>
                          <td>
                            <DeviceCount count={panel.deviceCount} incomplete={panel.incompleteDeviceCount} />
                          </td>
                          <td className="num">{panel.imageCount}</td>
                          <td>
                            <ProgressPill
                              status={panel.status}
                              pendingCount={panel.pendingCount}
                              isEmpty={panel.isEmpty}
                            />
                          </td>
                          {/* The mark is set here without opening the panel; a panel with a device cannot have it. */}
                          <td onClick={(e) => e.stopPropagation()}>
                            <IxCheckbox
                              label="Bu panoda primer cihaz yok"
                              checked={panel.isEmpty}
                              disabled={panel.deviceCount > 0 || markingPanel === panel.id}
                              onCheckedChange={(e) => e.detail !== panel.isEmpty && markEmpty(panel, e.detail)}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <NewPanelForm orderNo={orderNo} onCreated={(panel) => setPanels((current) => [...current, panel])} />
            </>
          )}
        </>
      )}
    </IxContent>
  );
}

// "3 cihaz · 1 eksik": devices still missing a report field are photographed again before the report.
function DeviceCount({ count, incomplete }) {
  if (count === 0) return <IxTypography textColor="secondary">—</IxTypography>;
  return (
    <span>
      {count} cihaz
      {incomplete > 0 && <IxTypography textColor="warning" className="inline-text">{` · ${incomplete} eksik`}</IxTypography>}
    </span>
  );
}

// Panels are added one after another in PL order; each new one goes to the end of the report.
function NewPanelForm({ orderNo, onCreated }) {
  const [panelNo, setPanelNo] = useState('');
  const [fieldError, setFieldError] = useState(null);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const panel = panelNo.trim();

  async function submit(event) {
    event.preventDefault();
    if (!panel) return;
    setSubmitting(true);
    setFieldError(null);
    setError(null);
    try {
      onCreated(await createPanel(orderNo, panel));
      setPanelNo('');
    } catch (err) {
      const text = fieldErrorText(err);
      if (text) setFieldError(text);
      else setError(`Pano eklenemedi: ${errorText(err)}`);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <IxCard className="open-panel">
      <IxCardContent>
        <IxTypography format="h5">Pano ekle</IxTypography>
        {error && (
          <IxMessageBar type="danger" onClosedChange={() => setError(null)}>
            {error}
          </IxMessageBar>
        )}
        <form className="open-panel-form" noValidate onSubmit={submit}>
          <IxInput
            label="Pano no"
            placeholder="ör. 11 veya 15.MA001"
            value={panelNo}
            className={fieldError ? 'ix-invalid' : undefined}
            invalidText={fieldError}
            onValueChange={(e) => {
              setPanelNo(e.detail);
              setFieldError(null);
            }}
          />
          <IxButton type="submit" variant="secondary" disabled={!panel} loading={submitting}>
            Pano ekle
          </IxButton>
        </form>
      </IxCardContent>
    </IxCard>
  );
}
