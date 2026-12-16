import {
  IxEmptyState,
  IxInput,
  IxMessageBar,
  IxSelect,
  IxSelectItem,
  IxSpinner,
  IxTypography,
} from '@siemens/ix-react';
import { iconSearch } from '@siemens/ix-icons/icons';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { isAbort } from '../api/client.js';
import { searchDevices } from '../api/devices.js';
import { getDeviceTypes } from '../api/images.js';
import { CompletenessPill } from '../components/CompletenessPill.jsx';
import { deviceTypeLabel, errorText } from '../lib/labels.js';
import { orderPath, panelPath } from '../lib/routes.js';

const SEARCH_DEBOUNCE_MS = 250;
const ALL_TYPES = 'all';

// Device search (§4.5), the "Cihaz ara" tab of the orders page: a part of a serial number, ID No or designation,
// optionally one device type. A result opens its panel. The search is kept in the URL (next to ?tab=devices),
// so going back from the panel shows it again.
export function DeviceSearch() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [q, setQ] = useState(searchParams.get('q') ?? '');
  const [type, setType] = useState(searchParams.get('type') ?? '');
  const [deviceTypes, setDeviceTypes] = useState([]);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    getDeviceTypes()
      .then((types) => setDeviceTypes(types.filter((t) => t.mergeKey)))
      .catch((err) => setError(`Cihaz türleri alınamadı: ${errorText(err)}`));
  }, []);

  // Search runs on the server, debounced; a newer search cancels the one still in flight.
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of [['q', q.trim()], ['type', type]]) {
            if (value) next.set(key, value);
            else next.delete(key);
          }
          return next;
        },
        { replace: true },
      );
      setLoading(true);
      searchDevices({ q, type, signal: controller.signal })
        .then((found) => {
          setResult(found);
          setError(null);
        })
        .catch((err) => !isAbort(err) && setError(`Cihazlar aranamadı: ${errorText(err)}`))
        .finally(() => !controller.signal.aborted && setLoading(false));
    }, q ? SEARCH_DEBOUNCE_MS : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // Only the search terms start a search; writing them to the URL must not start another one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, type]);

  const term = q.trim();
  const items = result?.items ?? [];

  return (
    <>
      <div className="page-toolbar">
        <IxInput
          className="search-input"
          type="text"
          placeholder="ör. 2606036, BC01, MCB01"
          aria-label="Seri no, ID No veya tanım ara"
          value={q}
          onValueChange={(e) => setQ(e.detail)}
        />
        <IxSelect
          className="type-select"
          aria-label="Cihaz türü"
          value={type || ALL_TYPES}
          onValueChange={(e) => setType(e.detail && e.detail !== ALL_TYPES ? e.detail : '')}
        >
          <IxSelectItem value={ALL_TYPES} label="Tüm türler" />
          {deviceTypes.map((t) => (
            <IxSelectItem key={t.key} value={t.key} label={deviceTypeLabel(t.key, t.label)} />
          ))}
        </IxSelect>
        <IxTypography format="body-sm" textColor="secondary">
          Seri no, ID No veya tanımın bir parçasıyla
        </IxTypography>
      </div>

      {error && (
        <IxMessageBar type="danger" className="page-message" onClosedChange={() => setError(null)}>
          {error}
        </IxMessageBar>
      )}

      {result === null ? (
        !error && (
          <div className="loading">
            <IxSpinner />
          </div>
        )
      ) : items.length === 0 ? (
        <IxEmptyState
          className="empty-state"
          layout="compact"
          icon={iconSearch}
          header={term ? `"${term}" ile eşleşen cihaz yok` : 'Bu türde kayıtlı cihaz yok'}
          description={
            term ? 'Numaranın başka bir parçasıyla ya da tüm türlerde dene.' : 'Onaylanan cihazlar burada listelenir.'
          }
        />
      ) : (
        <div className={`table-wrap${loading ? ' refreshing' : ''}`}>
          <table className="ix-table data-table">
            <thead>
              <tr>
                <th>Tür</th>
                <th>Seri no / ID No</th>
                <th>Tanım</th>
                <th>Sipariş</th>
                <th>Pano</th>
                <th>Durum</th>
              </tr>
            </thead>
            <tbody>
              {items.map((device) => {
                const to = panelPath({ orderNo: device.orderNo, panelNo: device.panelNo });
                return (
                  <tr key={device.id} className="clickable" onClick={() => navigate(to)}>
                    <td>{deviceTypeLabel(device.deviceType)}</td>
                    <td>
                      <Link className="code-link" to={to} onClick={(e) => e.stopPropagation()}>
                        {device.mergeKey}
                      </Link>
                    </td>
                    <td className="code">{[device.tag, device.designation].filter(Boolean).join(' ') || '—'}</td>
                    <td>
                      <Link className="code-link" to={orderPath(device.orderNo)} onClick={(e) => e.stopPropagation()}>
                        {device.orderNo}
                      </Link>
                    </td>
                    <td className="code">{device.panelNo}</td>
                    <td>
                      <CompletenessPill device={device} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {result.hasMore && (
            <IxTypography format="body-sm" textColor="secondary" className="table-note">
              İlk {items.length} sonuç gösteriliyor; aramayı daraltmak için numaranın daha uzun bir
              parçasını yaz.
            </IxTypography>
          )}
        </div>
      )}
    </>
  );
}
