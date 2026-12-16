import {
  IxButton,
  IxCard,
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
} from '@siemens/ix-react';
import { iconPlus, iconSearch } from '@siemens/ix-icons/icons';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { isAbort } from '../api/client.js';
import { createOrder, listOrders } from '../api/orders.js';
import { DeviceSearch } from '../components/DeviceSearch.jsx';
import { ProgressPill } from '../components/ProgressPill.jsx';
import { errorText, fieldErrorText, orderNoError } from '../lib/labels.js';
import { orderPath, panelPath } from '../lib/routes.js';

const SEARCH_DEBOUNCE_MS = 250;

// Orders and device search are two views of the same records: one page, two tabs. "Cihaz ara" is ?tab=devices
// (the old /devices address redirects here), so going back from a panel returns to the open tab.
export function OrdersPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') === 'devices' ? 'devices' : 'orders';
  const [q, setQ] = useState('');
  const [orders, setOrders] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [creating, setCreating] = useState(false);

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
      <div slot="header">
        <IxContentHeader headerTitle="Siparişler" />
        <IxTabs
          className="order-tabs"
          activeTabKey={tab}
          onTabChange={(e) => setSearchParams(e.detail === 'devices' ? { tab: 'devices' } : {}, { replace: true })}
        >
          <IxTabItem tabKey="orders">Siparişler</IxTabItem>
          <IxTabItem tabKey="devices">Cihaz ara</IxTabItem>
        </IxTabs>
      </div>

      {tab === 'devices' ? (
        <DeviceSearch />
      ) : (
        <OrdersTab
          q={q}
          onSearch={setQ}
          orders={orders}
          loading={loading}
          error={error}
          onCloseError={() => setError(null)}
          creating={creating}
          onCreate={setCreating}
        />
      )}
    </IxContent>
  );
}

// The "Siparişler" tab: search, new order, the list and opening a panel by its label.
function OrdersTab({ q, onSearch, orders, loading, error, onCloseError, creating, onCreate }) {
  const navigate = useNavigate();
  return (
    <>
      <div className="page-toolbar">
        <IxInput
          className="search-input"
          type="text"
          placeholder="Sipariş veya müşteri ara"
          aria-label="Sipariş veya müşteri ara"
          value={q}
          onValueChange={(e) => onSearch(e.detail)}
        />
        <IxButton icon={iconPlus} disabled={creating} onClick={() => onCreate(true)}>
          Yeni sipariş
        </IxButton>
      </div>

      {error && (
        <IxMessageBar type="danger" className="page-message" onClosedChange={onCloseError}>
          {error}
        </IxMessageBar>
      )}

      {creating && (
        <NewOrderForm onCreated={(order) => navigate(orderPath(order.orderNo))} onCancel={() => onCreate(false)} />
      )}

      {orders === null ? (
        <div className="loading">
          <IxSpinner />
        </div>
      ) : orders.length === 0 ? (
        <IxEmptyState
          className="empty-state"
          layout="compact"
          icon={q.trim() ? iconSearch : iconPlus}
          header={q.trim() ? `"${q.trim()}" ile eşleşen sipariş yok` : 'Henüz sipariş yok'}
          description={q.trim() ? 'Sipariş numarasını veya müşteri adını kontrol et.' : '"Yeni sipariş" ile ilk siparişi ekle.'}
        />
      ) : (
        <div className={`table-wrap${loading ? ' refreshing' : ''}`}>
          <table className="ix-table data-table">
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
    </>
  );
}

// A new order with its report header. Its panels are added on the order page afterwards.
// The same rules are checked here first and again by the server; a server rejection names the field.
function NewOrderForm({ onCreated, onCancel }) {
  const [values, setValues] = useState({ orderNo: '', customer: '', cubicleType: '', controlledBy: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function validate(trimmed) {
    const errors = {};
    const orderNo = orderNoError(trimmed.orderNo);
    if (orderNo) errors.orderNo = orderNo;
    if (!trimmed.customer) errors.customer = 'Müşteri gerekli';
    if (!trimmed.cubicleType) errors.cubicleType = 'Pano tipi gerekli';
    return errors;
  }

  async function submit(event) {
    event.preventDefault();
    const trimmed = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]));
    const errors = validate(trimmed);
    setFieldErrors(errors);
    setError(null);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      onCreated(await createOrder(trimmed));
    } catch (err) {
      const text = fieldErrorText(err);
      if (text) setFieldErrors({ [err.body.field]: text });
      else setError(`Sipariş kaydedilemedi: ${errorText(err)}`);
      setSubmitting(false);
    }
  }

  const input = (key, label, props = {}) => (
    <IxInput
      label={label}
      value={values[key]}
      className={fieldErrors[key] ? 'ix-invalid' : undefined}
      invalidText={fieldErrors[key]}
      onValueChange={(e) => setValues((current) => ({ ...current, [key]: e.detail }))}
      {...props}
    />
  );

  return (
    <IxCard className="open-panel page-message">
      <IxCardContent>
        <IxTypography format="h5">Yeni sipariş</IxTypography>
        <IxTypography format="body-sm" textColor="secondary">
          Müşteri ve pano tipi rapor başlığına yazılır. Panolar sipariş kaydedildikten sonra sipariş sayfasından eklenir.
        </IxTypography>
        {error && (
          <IxMessageBar type="danger" onClosedChange={() => setError(null)}>
            {error}
          </IxMessageBar>
        )}
        <form className="open-panel-form" onSubmit={submit} noValidate>
          {input('orderNo', 'Sipariş no', { required: true, placeholder: '7024064429' })}
          {input('customer', 'Müşteri', { required: true })}
          {input('cubicleType', 'Pano tipi', { required: true, placeholder: 'S8 SIVACON' })}
          {input('controlledBy', 'Kontrol eden')}
          <span className="message-actions">
            <IxButton type="submit" loading={submitting}>
              Kaydet
            </IxButton>
            <IxButton variant="tertiary" disabled={submitting} onClick={onCancel}>
              Vazgeç
            </IxButton>
          </span>
        </form>
      </IxCardContent>
    </IxCard>
  );
}

// A registered panel that is not in the list (e.g. another order) is opened by the numbers on its label.
function OpenPanelForm({ onOpen }) {
  const [orderNo, setOrderNo] = useState('');
  const [panelNo, setPanelNo] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const order = orderNo.trim();
  const panel = panelNo.trim();
  const orderError = orderNoError(order);

  function submit(event) {
    event.preventDefault();
    setSubmitted(true);
    if (!orderError && panel) onOpen({ orderNo: order, panelNo: panel });
  }

  return (
    <IxCard className="open-panel">
      <IxCardContent>
        <IxTypography format="h5">Pano etiketinden aç</IxTypography>
        <IxTypography format="body-sm" textColor="secondary">
          Pano etiketindeki sipariş ve pano numarasını gir. Kayıtlı olmayan sipariş önce "Yeni sipariş" ile eklenir.
        </IxTypography>
        <form className="open-panel-form" onSubmit={submit} noValidate>
          <IxInput
            label="Sipariş no"
            value={orderNo}
            required
            className={submitted && orderError ? 'ix-invalid' : undefined}
            invalidText={orderError}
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
      </IxCardContent>
    </IxCard>
  );
}
