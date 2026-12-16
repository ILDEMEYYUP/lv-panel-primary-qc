import { IxButton, IxFieldLabel, IxInput, IxMessageBar, IxTypography, showToast } from '@siemens/ix-react';
import { useState } from 'react';
import { editDevice } from '../api/devices.js';
import { anotherPanelConflict, locksResubmit } from '../lib/commitErrors.js';
import { formatDateTime } from '../lib/format.js';
import { errorText, fieldErrorText, fieldExample, fieldLabel } from '../lib/labels.js';
import { ScoreBadge } from './ScoreBadge.jsx';

// "Düzenle" on a device row: every field of the approved device, changed and saved here. Each value shows
// where it stands — the score and note of the reading it came from, or "Elle düzeltildi" with the time once it
// was typed by hand. Only changed values are sent. A new ID No of another device is refused like an approval
// (409): the reason under the ID No, a toast, and the panel that device is in one click away.
export function DeviceEditor({ device, type, onSaved, onCancel, onGoTo }) {
  const initial = Object.fromEntries(type.fields.map(({ key }) => [key, valueOf(device, type, key) ?? '']));
  const [values, setValues] = useState(initial);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [conflict, setConflict] = useState(null);
  // The server refused these values: the same request is not sent again until a value changes.
  const [locked, setLocked] = useState(false);
  const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => value.trim() !== initial[key]));
  const hasChanges = Object.keys(changed).length > 0;

  function change(key, value) {
    setValues((current) => ({ ...current, [key]: value }));
    setLocked(false);
    setFieldErrors((current) => ({ ...current, [key]: undefined }));
  }

  async function save() {
    if (submitting || locked) return;
    if (!hasChanges) return onCancel();
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    setConflict(null);
    try {
      const outcome = await editDevice(device.id, changed);
      showToast({
        type: 'success',
        title: `Cihaz güncellendi: ${outcome.device.mergeKey}`,
        message: `değişen: ${outcome.changed.map((key) => fieldLabel(key)).join(', ')}`,
      });
      onSaved(outcome.device);
    } catch (err) {
      if (locksResubmit(err)) setLocked(true);
      const found = anotherPanelConflict(err, { deviceType: device.deviceType, mergeKey: type.mergeKey });
      if (found) {
        setConflict(found);
        setFieldErrors({ [type.mergeKey]: found.fieldMessage });
        showToast({ type: 'warning', title: found.title, message: found.message });
      } else if (fieldErrorText(err)) {
        setFieldErrors({ [err.body.field]: fieldErrorText(err) });
      } else {
        setError(`Kaydedilemedi: ${errorText(err)}`);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="device-editor">
      <IxTypography format="body-sm" textColor="secondary">
        Onaylanmış cihazın değerlerini düzelt. Değiştirdiğin alan "Elle düzeltildi" olarak işaretlenir ve rapora yeni
        değer girer.
      </IxTypography>
      {error && (
        <IxMessageBar type="danger" onClosedChange={() => setError(null)}>
          {error}
        </IxMessageBar>
      )}
      <div className="fields device-editor-fields">
        {type.fields.map(({ key, label }) => {
          const inputId = `edit-${device.id}-${key}`;
          const required = key === type.mergeKey;
          const status = fieldStatus(device, key);
          const example = fieldExample(type.key, key);
          return (
            <div className="field" key={key}>
              <IxFieldLabel htmlFor={inputId} required={required}>
                {fieldLabel(key, label)}
              </IxFieldLabel>
              <div className="field-row">
                <IxInput
                  id={inputId}
                  className={`field-input${fieldErrors[key] ? ' ix-invalid' : ''}`}
                  required={required}
                  value={values[key]}
                  placeholder={example && `ör. ${example}`}
                  helperText={changed[key] !== undefined ? 'Kaydedince elle düzeltildi sayılır' : (status.text ?? undefined)}
                  invalidText={fieldErrors[key]}
                  onValueChange={(e) => change(key, e.detail)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.repeat && save()}
                />
                {status.score != null && changed[key] === undefined && <ScoreBadge score={status.score} />}
              </div>
            </div>
          );
        })}
      </div>
      {conflict && (
        <IxMessageBar type="warning" persistent>
          <div className="message-body">
            <span>{conflict.message} Bu cihazın numarası değiştirilemez; doğru cihaz o panoda olabilir.</span>
            <span className="message-actions">
              <IxButton variant="secondary" onClick={() => onGoTo(conflict.existing)}>
                {conflict.goToLabel}
              </IxButton>
            </span>
          </div>
        </IxMessageBar>
      )}
      <div className="actions">
        <IxButton disabled={!hasChanges || locked} loading={submitting} onClick={save}>
          Kaydet
        </IxButton>
        <IxButton variant="secondary" disabled={submitting} onClick={onCancel}>
          Vazgeç
        </IxButton>
      </div>
      {locked && (
        <IxTypography format="body-sm" textColor="warning">
          Bu değerler kaydedilemedi; aynı değerlerle tekrar gönderilmez. Bir değeri düzelt.
        </IxTypography>
      )}
    </div>
  );
}

// tag / designation / yellowLabel are columns of the device; the merge key is the device's own; the rest are rows.
function valueOf(device, type, key) {
  if (['tag', 'designation', 'yellowLabel'].includes(key)) return device[key];
  if (key === type.mergeKey) return device.mergeKey;
  return device.fields.find((f) => f.key === key)?.value ?? null;
}

// Where a value stands: the reading's score and note, or "Elle düzeltildi" with the time of the edit.
export function fieldStatus(device, key) {
  const editedAt = device.edits?.[key];
  if (editedAt) return { score: null, text: `Elle düzeltildi · ${formatDateTime(editedAt)}`, edited: true };
  const field = device.fields.find((f) => f.key === key);
  return { score: field?.score ?? null, text: field?.note ?? null, edited: field?.note === 'Elle düzeltildi' };
}
