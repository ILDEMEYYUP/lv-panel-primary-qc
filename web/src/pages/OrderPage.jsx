import {
  IxButton,
  IxContent,
  IxContentHeader,
  IxEmptyState,
  IxInput,
  IxMessageBar,
  IxSpinner,
  IxTypography,
} from '@siemens/ix-react';
import { iconReportText, iconSearch } from '@siemens/ix-icons/icons';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { getOrder, listPanels } from '../api/orders.js';
import { ProgressPill } from '../components/ProgressPill.jsx';
import { errorText } from '../lib/labels.js';
import { panelPath, reportPath } from '../lib/routes.js';

// The panels of one order; choosing a panel opens its workspace.
export function OrderPage() {
  const { orderNo } = useParams();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [panels, setPanels] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState(null);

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
      <IxContentHeader
        slot="header"
        hasBackButton
        onBackButtonClick={() => navigate('/orders')}
        headerTitle={`Sipariş ${orderNo}`}
        headerSubtitle={subtitle || undefined}
      >
        {order && (
          <IxButton variant="secondary" icon={iconReportText} onClick={() => navigate(reportPath(orderNo))}>
            Rapor
          </IxButton>
        )}
      </IxContentHeader>

      {error && (
        <IxMessageBar type="danger" className="page-message" onClosedChange={() => setError(null)}>
          {error}
        </IxMessageBar>
      )}

      {notFound ? (
        <IxEmptyState
          icon={iconSearch}
          header="Sipariş bulunamadı"
          description={`${orderNo} numaralı sipariş kayıtlı değil. İlk fotoğraf yüklendiğinde oluşturulur.`}
        />
      ) : panels === null ? (
        !error && (
          <div className="loading">
            <IxSpinner />
          </div>
        )
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Pano no</th>
                  <th className="num">Cihaz</th>
                  <th className="num">Fotoğraf</th>
                  <th>Durum</th>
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
                      <td className="num">{panel.deviceCount}</td>
                      <td className="num">{panel.imageCount}</td>
                      <td>
                        <ProgressPill status={panel.status} pendingCount={panel.pendingCount} isEmpty={panel.isEmpty} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <NewPanelForm onOpen={(panelNo) => navigate(panelPath({ orderNo, panelNo }))} />
        </>
      )}
    </IxContent>
  );
}

function NewPanelForm({ onOpen }) {
  const [panelNo, setPanelNo] = useState('');
  const panel = panelNo.trim();

  return (
    <section className="card open-panel">
      <IxTypography format="h5">Listede olmayan bir pano</IxTypography>
      <form
        className="open-panel-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (panel) onOpen(panel);
        }}
      >
        <IxInput label="Pano no" value={panelNo} onValueChange={(e) => setPanelNo(e.detail)} />
        <IxButton type="submit" variant="secondary" disabled={!panel}>
          Çalışma alanını aç
        </IxButton>
      </form>
    </section>
  );
}
