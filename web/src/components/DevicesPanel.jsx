import { IxButton, IxCheckbox, IxEmptyState, IxPill, IxTypography } from '@siemens/ix-react';
import { iconSearch } from '@siemens/ix-icons/icons';
import { useState } from 'react';
import { deviceTypeLabel, fieldLabel } from '../lib/labels.js';
import { StepHeader } from './StepHeader.jsx';

// The devices already recorded in this panel, one table per device type. The merge key comes first: the
// operator recognises a device by its ID No. A device is "eksik" while a field the PL report needs is empty
// (deviceTypes.js: reportRequired); that never blocks saving, it only shows what is still to be photographed.
// With a photo waiting for review, each device of its type offers to take that photo (onAssign).
export function DevicesPanel({ devices, deviceTypes, assignType = null, assigning = false, onAssign }) {
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const incompleteCount = devices.filter((d) => d.complete === false).length;
  const shown = onlyIncomplete ? devices.filter((d) => d.complete === false) : devices;
  const types = deviceTypes.filter((type) => shown.some((d) => d.deviceType === type.key));

  return (
    <section className="devices-panel">
      <StepHeader
        step={3}
        title={`Bu panodaki cihazlar (${devices.length})`}
        description="Onayladığın fotoğraflardan oluşan cihaz kayıtları. Rapora bunlar girer."
      >
        {incompleteCount > 0 && (
          <IxTypography format="body-sm" textColor="warning">
            {incompleteCount} eksik
          </IxTypography>
        )}
      </StepHeader>
      {devices.length === 0 ? (
        <IxTypography textColor="secondary">Bu panoda henüz kayıtlı cihaz yok. Onaylanan fotoğraflar cihaz kaydı açar.</IxTypography>
      ) : (
        <>
          <IxCheckbox
            label="Yalnızca eksik olanlar"
            checked={onlyIncomplete}
            disabled={incompleteCount === 0 && !onlyIncomplete}
            onCheckedChange={(e) => setOnlyIncomplete(e.detail)}
          />
          {types.length === 0 ? (
            <IxEmptyState layout="compact" icon={iconSearch} header="Eksik cihaz yok" />
          ) : (
            types.map((type) => (
              <DeviceTable
                key={type.key}
                type={type}
                devices={shown.filter((d) => d.deviceType === type.key)}
                canAssign={assignType === type.key}
                assigning={assigning}
                onAssign={onAssign}
              />
            ))
          )}
        </>
      )}
    </section>
  );
}

function DeviceTable({ type, devices, canAssign, assigning, onAssign }) {
  // Tag and designation are derived from the yellow label, which is shown instead.
  const columns = type.fields.filter((f) => f.key !== type.mergeKey && !f.derivedFrom);
  return (
    <div className="table-wrap">
      <IxTypography format="h5">{deviceTypeLabel(type.key, type.label)}</IxTypography>
      <table className="ix-table data-table">
        <thead>
          <tr>
            <th>{fieldLabel(type.mergeKey)}</th>
            {columns.map((f) => (
              <th key={f.key}>{fieldLabel(f.key, f.label)}</th>
            ))}
            <th>Durum</th>
            {canAssign && <th aria-label="Fotoğraf" />}
          </tr>
        </thead>
        <tbody>
          {devices.map((device) => (
            <tr key={device.id}>
              <td className="code">{device.mergeKey}</td>
              {columns.map((f) => (
                <td key={f.key}>
                  <DeviceValue value={deviceValue(device, f.key)} missing={device.missingFields.includes(f.key)} />
                </td>
              ))}
              <td>
                <CompletenessPill device={device} />
              </td>
              {canAssign && (
                <td className="num">
                  <IxButton variant="tertiary" disabled={assigning} onClick={() => onAssign(device)}>
                    Bu fotoğrafı bu cihaza ekle
                  </IxButton>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Empty is shown as such, never as a blank cell: a field the report needs reads "boş" in warning colour.
function DeviceValue({ value, missing }) {
  if (value) return <span className="code">{value}</span>;
  return (
    <IxTypography format="body-sm" textColor={missing ? 'warning' : 'secondary'}>
      {missing ? 'boş' : '—'}
    </IxTypography>
  );
}

function CompletenessPill({ device }) {
  if (device.complete === null) return null;
  return device.complete ? (
    <IxPill variant="success">tamam</IxPill>
  ) : (
    <IxPill variant="warning" tooltipText={`Boş: ${device.missingFields.map((k) => fieldLabel(k)).join(', ')}`}>
      eksik
    </IxPill>
  );
}

// tag / designation / yellowLabel are columns of the device record; the rest are field rows.
export function deviceValue(device, key) {
  if (['tag', 'designation', 'yellowLabel'].includes(key)) return device[key];
  return device.fields.find((f) => f.key === key)?.value ?? null;
}
