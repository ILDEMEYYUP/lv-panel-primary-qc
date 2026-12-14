import { IxButton, IxCheckbox, IxEmptyState, IxPill, IxTypography } from '@siemens/ix-react';
import { iconCheckboxes, iconSearch } from '@siemens/ix-icons/icons';
import { useState } from 'react';
import { deviceTypeLabel, fieldLabel } from '../lib/labels.js';
import { StepHeader } from './StepHeader.jsx';

// The devices already recorded in this panel, one table per device type. The merge key comes first: the
// operator recognises a device by its ID No. A device is "eksik" while a field the PL report needs is empty
// (deviceTypes.js: reportRequired); that never blocks saving, it only shows what is still to be photographed.
// Only while a photo awaiting review is selected (assignPhoto: its name and type), each device of that type
// offers to take it (onAssign), and a line above the tables says which photo that is.
export function DevicesPanel({ devices, deviceTypes, assignPhoto = null, assigning = false, onAssign }) {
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
          <IxButton variant="tertiary" onClick={() => setOnlyIncomplete((current) => !current)}>
            {onlyIncomplete ? 'Tümünü göster' : `${incompleteCount} eksik — göster`}
          </IxButton>
        )}
      </StepHeader>
      {devices.length === 0 ? (
        <IxEmptyState
          layout="compact"
          icon={iconCheckboxes}
          header="Henüz onaylanmış cihaz yok"
          description="Fotoğrafları 2. adımda onayladıkça cihaz kayıtları burada oluşur."
        />
      ) : (
        <>
          <IxCheckbox
            label="Yalnızca eksik olanlar"
            checked={onlyIncomplete}
            disabled={incompleteCount === 0 && !onlyIncomplete}
            onCheckedChange={(e) => setOnlyIncomplete(e.detail)}
          />
          {assignPhoto && (
            <IxTypography format="body-sm" textColor="secondary">
              Seçili fotoğraf: <strong>{assignPhoto.name}</strong>. ID No'su görünmüyorsa ait olduğu cihazın satırında
              "Bu fotoğrafı bu cihaza ekle"ye bas.
            </IxTypography>
          )}
          {types.length === 0 ? (
            <IxEmptyState layout="compact" icon={iconSearch} header="Eksik cihaz yok" />
          ) : (
            types.map((type) => (
              <DeviceTable
                key={type.key}
                type={type}
                devices={shown.filter((d) => d.deviceType === type.key)}
                canAssign={assignPhoto?.deviceType === type.key}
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
      <IxTypography format="h5">
        {deviceTypeLabel(type.key, type.label)}
        {/* Scope decision: only circuit breakers are read from photos. */}
        {!type.extract && (
          <IxTypography format="body-sm" textColor="secondary" className="inline-text">
            {' '}
            — elle girilir · otomatik okuma yalnızca kesiciler için
          </IxTypography>
        )}
      </IxTypography>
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
    <IxPill
      variant="warning"
      className="hint-pill"
      tooltipText={`Boş alanlar: ${device.missingFields.map((k) => fieldLabel(k)).join(', ')}`}
    >
      eksik
    </IxPill>
  );
}

// tag / designation / yellowLabel are columns of the device record; the rest are field rows.
export function deviceValue(device, key) {
  if (['tag', 'designation', 'yellowLabel'].includes(key)) return device[key];
  return device.fields.find((f) => f.key === key)?.value ?? null;
}
