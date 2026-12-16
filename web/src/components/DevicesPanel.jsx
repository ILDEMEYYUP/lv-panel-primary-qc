import { IxButton, IxCheckbox, IxEmptyState, IxTypography } from '@siemens/ix-react';
import { iconChevronDownSmall, iconChevronUpSmall, iconSearch } from '@siemens/ix-icons/icons';
import { Fragment, useState } from 'react';
import { deviceTypeLabel, fieldLabel } from '../lib/labels.js';
import { CompletenessPill } from './CompletenessPill.jsx';
import { DeviceEditor, fieldStatus } from './DeviceEditor.jsx';

// The panel's state, not a step of the work: one line under the page header ("Bu panoda 5 cihaz · 2 eksik")
// that opens the device tables, closed by default. Devices are the records the approved photos made, one
// table per device type, ID No first. A device is "eksik" while a field the PL report needs is empty
// (deviceTypes.js: reportRequired); that never blocks saving. Only while a photo awaiting review is selected
// (assignPhoto: its name and type), each device of that type offers to take it (onAssign).
// "Düzenle" opens a device's values under its row (DeviceEditor); onEdited gets the saved device.
// A panel with no device can be marked as having nothing for the primary list (emptyMark: { checked, busy,
// onChange }); the mark is what prints "PRİMER LİSTEYE YAZILACAK CİHAZ YOKTUR." in the report.
export function DevicesPanel({
  devices,
  deviceTypes,
  assignPhoto = null,
  assigning = false,
  onAssign,
  onEdited,
  onGoTo,
  emptyMark = null,
}) {
  const [open, setOpen] = useState(false);
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const incompleteCount = devices.filter((d) => d.complete === false).length;
  const shown = onlyIncomplete ? devices.filter((d) => d.complete === false) : devices;
  const types = deviceTypes.filter((type) => shown.some((d) => d.deviceType === type.key));

  return (
    <section className="devices-panel">
      <div className="devices-summary">
        {devices.length === 0 ? (
          <>
            <IxTypography textColor="secondary">
              {emptyMark?.checked ? 'Bu panoda primer cihaz yok — raporda bildirim satırı basılır' : 'Bu panoda henüz onaylanmış cihaz yok'}
            </IxTypography>
            {emptyMark && (
              <IxCheckbox
                className="empty-mark"
                label="Bu panoda primer cihaz yok"
                checked={emptyMark.checked}
                disabled={emptyMark.busy}
                onCheckedChange={(e) => emptyMark.onChange(e.detail)}
              />
            )}
          </>
        ) : (
          <>
            <IxTypography>
              Bu panoda {devices.length} cihaz
              {incompleteCount > 0 && ' · '}
            </IxTypography>
            {incompleteCount > 0 && (
              // Opens the tables with only the incomplete devices.
              <IxButton
                variant="tertiary"
                className="incomplete-link"
                onClick={() => {
                  setOnlyIncomplete(true);
                  setOpen(true);
                }}
              >
                {incompleteCount} eksik
              </IxButton>
            )}
            <IxButton
              variant="tertiary"
              className="devices-toggle"
              icon={open ? iconChevronUpSmall : iconChevronDownSmall}
              aria-expanded={open}
              onClick={() => setOpen((current) => !current)}
            >
              {open ? 'gizle' : 'göster'}
            </IxButton>
          </>
        )}
      </div>

      {open && devices.length > 0 && (
        <div className="devices-body">
          <IxTypography format="body-sm" textColor="secondary">
            Onayladığın fotoğraflardan oluşan cihaz kayıtları. Rapora bunlar girer.
          </IxTypography>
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
                editingId={editingId}
                onEdit={setEditingId}
                onEdited={(device) => {
                  setEditingId(null);
                  onEdited(device);
                }}
                onGoTo={onGoTo}
              />
            ))
          )}
        </div>
      )}
    </section>
  );
}

function DeviceTable({ type, devices, canAssign, assigning, onAssign, editingId, onEdit, onEdited, onGoTo }) {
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
            <th aria-label="Düzenle" />
            {canAssign && <th aria-label="Fotoğraf" />}
          </tr>
        </thead>
        <tbody>
          {devices.map((device) => (
            <Fragment key={device.id}>
              <tr>
                <td>
                  <DeviceValue value={device.mergeKey} edited={fieldStatus(device, type.mergeKey).edited} />
                </td>
                {columns.map((f) => (
                  <td key={f.key}>
                    <DeviceValue
                      value={deviceValue(device, f.key)}
                      missing={device.missingFields.includes(f.key)}
                      edited={fieldStatus(device, f.key).edited}
                    />
                  </td>
                ))}
                <td>
                  <CompletenessPill device={device} />
                </td>
                <td className="num">
                  <IxButton
                    variant="tertiary"
                    aria-expanded={editingId === device.id}
                    onClick={() => onEdit(editingId === device.id ? null : device.id)}
                  >
                    {editingId === device.id ? 'Kapat' : 'Düzenle'}
                  </IxButton>
                </td>
                {canAssign && (
                  <td className="num">
                    <IxButton variant="tertiary" disabled={assigning} onClick={() => onAssign(device)}>
                      Bu fotoğrafı bu cihaza ekle
                    </IxButton>
                  </td>
                )}
              </tr>
              {editingId === device.id && (
                <tr className="device-editor-row">
                  <td colSpan={columns.length + 3 + (canAssign ? 1 : 0)}>
                    <DeviceEditor
                      device={device}
                      type={type}
                      onSaved={onEdited}
                      onCancel={() => onEdit(null)}
                      onGoTo={onGoTo}
                    />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Empty is shown as such, never as a blank cell: a field the report needs reads "boş" in warning colour.
// A value typed by hand says so under it.
function DeviceValue({ value, missing = false, edited = false }) {
  if (value) {
    return (
      <>
        <span className="code">{value}</span>
        {edited && (
          <IxTypography format="body-sm" textColor="secondary">
            Elle düzeltildi
          </IxTypography>
        )}
      </>
    );
  }
  return (
    <IxTypography format="body-sm" textColor={missing ? 'warning' : 'secondary'}>
      {missing ? 'boş' : '—'}
    </IxTypography>
  );
}

// tag / designation / yellowLabel are columns of the device record; the rest are field rows.
export function deviceValue(device, key) {
  if (['tag', 'designation', 'yellowLabel'].includes(key)) return device[key];
  return device.fields.find((f) => f.key === key)?.value ?? null;
}
