import { IxMessageBar, IxSpinner, IxTypography } from '@siemens/ix-react';
import { Fragment, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { getReportModel } from '../api/reports.js';
import { deviceTypeLabel, errorText } from '../lib/labels.js';
import { panelPath } from '../lib/routes.js';
import { CompletenessPill } from './CompletenessPill.jsx';

// Device types in PL column order: breaker, current transformer, voltage transformer, relay.
const TYPE_ORDER = ['circuit_breaker', 'current_transformer', 'voltage_transformer', 'relay'];

// Every panel of the order with its devices on one screen, in PL order. Fed from the report model, so it
// lists exactly what the report will print. A row opens its panel.
export function OrderDevices({ orderNo }) {
  const navigate = useNavigate();
  const [model, setModel] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setModel(null);
    getReportModel(orderNo)
      .then((m) => !cancelled && setModel(m))
      .catch((err) => !cancelled && setError(`Cihazlar alınamadı: ${errorText(err)}`));
    return () => {
      cancelled = true;
    };
  }, [orderNo]);

  if (error) {
    return (
      <IxMessageBar type="danger" className="page-message" onClosedChange={() => setError(null)}>
        {error}
      </IxMessageBar>
    );
  }
  if (!model) {
    return (
      <div className="loading">
        <IxSpinner />
      </div>
    );
  }

  const { summary } = model;
  return (
    <div className="table-wrap">
      <IxTypography format="body-sm" textColor="secondary" className="table-note">
        {[
          `${summary.panelCount} pano`,
          `${summary.deviceCount} cihaz`,
          summary.incompleteDeviceCount > 0 && `${summary.incompleteDeviceCount} eksik`,
          summary.pendingImageCount > 0 && `${summary.pendingImageCount} fotoğraf onay bekliyor`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </IxTypography>
      <table className="ix-table data-table order-devices">
        <thead>
          <tr>
            <th>Pano</th>
            <th>Tür</th>
            <th>Seri no / ID No</th>
            <th>Tanım</th>
            <th>In</th>
            <th>MLFB</th>
            <th>Durum</th>
          </tr>
        </thead>
        <tbody>
          {model.panels.map((panel) => {
            const to = panelPath({ orderNo, panelNo: panel.panelNo });
            const devices = TYPE_ORDER.flatMap((type) =>
              (panel.devices[type] ?? []).map((device) => ({ ...device, deviceType: type })),
            );
            const panelCell = (
              <td rowSpan={Math.max(1, devices.length)} className="panel-cell">
                <Link className="code-link" to={to} onClick={(e) => e.stopPropagation()}>
                  {panel.panelNo}
                </Link>
              </td>
            );
            if (devices.length === 0) {
              return (
                <tr key={panel.panelNo} className="clickable" onClick={() => navigate(to)}>
                  {panelCell}
                  <td colSpan={6}>
                    <IxTypography format="body-sm" textColor="secondary">
                      {panel.isEmpty ? 'Primer listeye yazılacak cihaz yok' : 'Henüz cihaz kaydedilmedi'}
                    </IxTypography>
                  </td>
                </tr>
              );
            }
            return (
              <Fragment key={panel.panelNo}>
                {devices.map((device, i) => (
                  <tr key={device.id} className="clickable" onClick={() => navigate(to)}>
                    {i === 0 && panelCell}
                    <td>{deviceTypeLabel(device.deviceType)}</td>
                    <td className="code">{device.mergeKey}</td>
                    <td className="code">{[device.tag, device.designation].filter(Boolean).join(' ') || '—'}</td>
                    <td className="code">{device.ratedCurrent ?? ''}</td>
                    <td className="code">{device.productCode ?? ''}</td>
                    <td>
                      <CompletenessPill device={device} />
                    </td>
                  </tr>
                ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
