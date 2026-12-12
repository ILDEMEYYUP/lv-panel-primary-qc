import {
  IxButton,
  IxContent,
  IxContentHeader,
  IxInput,
  IxMessageBar,
  IxSpinner,
  IxTypography,
} from '@siemens/ix-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { isAbort } from '../api/client.js';
import { listOrders } from '../api/orders.js';
import { ProgressPill } from '../components/ProgressPill.jsx';
import { errorText } from '../lib/labels.js';
import { orderPath, panelPath } from '../lib/routes.js';

const SEARCH_DEBOUNCE_MS = 250;

export function OrdersPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [orders, setOrders] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Search runs on the server, debounced; a newer search cancels the one still in flight.
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      listOrders({ q, signal: controller.signal })
        .then((result) => {
          setOrders(result);
          setError(null);
        })
        .catch((err) => !isAbort(err) && setError(`Siparişler alınamadı: ${errorText(err)}`))
        .finally(() => !controller.signal.aborted && setLoading(false));
    }, q ? SEARCH_DEBOUNCE_MS : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  return (
    <IxContent>
      <IxContentHeader slot="header" headerTitle="Siparişler">
        <IxInput
          className="search-input"
          type="text"
          placeholder="Sipariş veya müşteri ara"
          aria-label="Sipariş veya müşteri ara"
          value={q}
          onValueChange={(e) => setQ(e.detail)}
        />
      </IxContentHeader>

      {error && (
        <IxMessageBar type="danger" className="page-message" onClosedChange={() => setError(null)}>
          {error}
        </IxMessageBar>
      )}

      {orders === null ? (
        <div className="loading">
          <IxSpinner />
        </div>
      ) : orders.length === 0 ? (
        <IxTypography textColor="secondary" className="empty-text">
          {q.trim() ? `"${q.trim()}" ile eşleşen sipariş yok.` : 'Henüz sipariş yok.'}
        </IxTypography>
      ) : (
        <div className={`table-wrap${loading ? ' refreshing' : ''}`}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Sipariş no</th>
                <th>Müşteri</th>
                <th>Pano tipi</th>
                <th className="num">Pano</th>
                <th className="num">Cihaz</th>
                <th>Durum</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.orderNo} className="clickable" onClick={() => navigate(orderPath(order.orderNo))}>
                  <td>
                    <Link className="code-link" to={orderPath(order.orderNo)} onClick={(e) => e.stopPropagation()}>
                      {order.orderNo}
                    </Link>
                  </td>
                  <td>{order.customer ?? '—'}</td>
                  <td>{order.cubicleType ?? '—'}</td>
                  <td className="num">{order.panelCount}</td>
                  <td className="num">{order.deviceCount}</td>
                  <td>
                    <ProgressPill status={order.status} pendingCount={order.pendingCount} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <OpenPanelForm onOpen={(target) => navigate(panelPath(target))} />
    </IxContent>
  );
}

// An order that is not in the list yet starts with its first upload; the operator opens its
// panel by the numbers on the label.
function OpenPanelForm({ onOpen }) {
  const [orderNo, setOrderNo] = useState('');
  const [panelNo, setPanelNo] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const order = orderNo.trim();
  const panel = panelNo.trim();

  function submit(event) {
    event.preventDefault();
    setSubmitted(true);
    if (order && panel) onOpen({ orderNo: order, panelNo: panel });
  }

  return (
    <section className="card open-panel">
      <IxTypography format="h5">Listede olmayan bir pano</IxTypography>
      <IxTypography format="body-sm" textColor="secondary">
        Pano etiketindeki sipariş ve pano numarasını gir. Sipariş ve pano ilk fotoğraf yüklendiğinde kaydedilir.
      </IxTypography>
      <form className="open-panel-form" onSubmit={submit} noValidate>
        <IxInput
          label="Sipariş no"
          value={orderNo}
          required
          className={submitted && !order ? 'ix-invalid' : undefined}
          invalidText="Sipariş no gerekli"
          onValueChange={(e) => setOrderNo(e.detail)}
        />
        <IxInput
          label="Pano no"
          value={panelNo}
          required
          className={submitted && !panel ? 'ix-invalid' : undefined}
          invalidText="Pano no gerekli"
          onValueChange={(e) => setPanelNo(e.detail)}
        />
        <IxButton type="submit" variant="secondary">
          Çalışma alanını aç
        </IxButton>
      </form>
    </section>
  );
}
