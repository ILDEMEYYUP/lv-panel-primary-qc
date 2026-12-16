import {
  IxButton,
  IxCard,
  IxCardContent,
  IxDropdownButton,
  IxDropdownItem,
  IxFieldLabel,
  IxInput,
  IxTypography,
} from '@siemens/ix-react';
import { useRef } from 'react';
import { deviceTypeLabel, fieldExample, fieldLabel } from '../lib/labels.js';
import { scoreExplanation, scoreLevel } from '../lib/score.js';
import { ScoreBadge } from './ScoreBadge.jsx';
import { StepHeader } from './StepHeader.jsx';

// The form always follows the selected device type's definition from the API. With a photo
// selected, its extracted values and scores fill the form; without one, values are typed by hand.
// Every field stays editable whatever its score; the score only picks the colour and the
// explanation line under the value. A field the server rejected shows the server's reason instead.
// "Mevcut cihaza ekle" sends the same values to a device of this panel chosen by the operator, for a photo
// that does not show the ID No. collectRef lets the devices table below do the same from its rows.
export function FieldsPanel({
  deviceType,
  image,
  values,
  onChange,
  fieldErrors,
  submitting,
  locked = false,
  onSubmit,
  onSkip,
  devices = [],
  onAssign,
  collectRef,
  batchSize = 0,
}) {
  const extracted = new Map(image?.fields.map((f) => [f.key, f]));
  // Scores exist only once the photo has been read; until then one note replaces a per-field line.
  const scored = !!image?.fields.some((f) => f.score != null);
  const reviewed = image?.status === 'reviewed';
  const canSubmit = !!image && !reviewed && !submitting;

  // Shown value: the operator's edit, else the approved value, else the extracted one.
  const shownValue = (key) => values[key] ?? extracted.get(key)?.reviewedValue ?? extracted.get(key)?.value ?? '';

  // Submit reads the inputs themselves, not React state. ix-input change events are rendered at
  // default priority while a click or Enter is handled at once, so fast typing (or a barcode scanner
  // that types and presses Enter) would otherwise send values without the last keystrokes.
  const inputs = useRef({});
  const collect = () =>
    Object.fromEntries(deviceType.fields.map(({ key }) => [key, inputs.current[key]?.value ?? shownValue(key)]));
  // locked: the server refused these values; the same request is not sent again until a value changes.
  const submit = () => {
    if (!canSubmit || locked) return;
    onSubmit(collect());
  };
  if (collectRef) collectRef.current = canSubmit ? collect : null;
  const lastIndex = deviceType.fields.length - 1;

  // The ID No was not read on this photo but suggested by the photos uploaded with it, and the operator
  // has not changed it: say so, and let them drop the assumption or choose another device.
  const keyField = extracted.get(deviceType.mergeKey);
  const assumed = !reviewed && keyField?.inferred && shownValue(deviceType.mergeKey) === keyField.value;

  return (
    <>
      <StepHeader
        step={2}
        title="Okunanları doğrula"
        description="Sistem alanları okudu. Yeşil skor yüksek güven, kırmızı düşük güven demek. Kontrol et, gerekirse düzelt, onayla."
      >
        <IxTypography format="body-sm" textColor="secondary">
          {deviceTypeLabel(deviceType.key, deviceType.label)}
        </IxTypography>
      </StepHeader>

      <IxTypography format="body-sm" textColor={reviewed ? 'success' : 'secondary'}>
        {reviewed
          ? deviceType.mergeKey
            ? 'Bu fotoğraf onaylandı; değerler cihaz kaydına yazıldı.'
            : 'Bu pano etiketi onaylandı.'
          : !image
            ? 'Fotoğraf seçilmedi — değerler bir fotoğrafa bağlı kaydedilir; önce fotoğraf yükle veya seç.'
            : !scored
              ? deviceType.extract
                ? 'Bu fotoğraf otomatik okunamadı — değerleri elle gir.'
                : 'Bu cihaz türü otomatik okunmuyor — değerleri elle gir.'
              : null}
      </IxTypography>

      {assumed && (
        <div className="batch-assumption">
          <IxTypography format="body-sm">
            Birlikte yüklenen {batchSize} fotoğrafla aynı cihaza ait sayıldı: <strong>{keyField.value}</strong>
          </IxTypography>
          <IxDropdownButton variant="tertiary" label="Değiştir" disabled={submitting}>
            <IxDropdownItem label="Varsayımı kaldır" onClick={() => onChange(deviceType.mergeKey, '')} />
            {devices
              .filter((device) => device.mergeKey !== keyField.value)
              .map((device) => (
                <IxDropdownItem
                  key={device.id}
                  label={`Başka cihaza ekle: ${[device.mergeKey, device.yellowLabel].filter(Boolean).join(' · ')}`}
                  onClick={() => canSubmit && onAssign(device.id)}
                />
              ))}
          </IxDropdownButton>
        </div>
      )}

      <IxCard>
        <IxCardContent className="fields">
          {deviceType.fields.map((definition, index) => {
            const field = extracted.get(definition.key) ?? { ...definition, value: null, score: null, note: null };
            const serverError = fieldErrors?.[definition.key];
            const inputId = `field-${definition.key}`;
            const required = definition.key === deviceType.mergeKey;
            // Nothing was read for an optional field: that is not an error. A photo often shows only some
            // fields; the rest come from another photo of the same device.
            const notInPhoto = scored && field.value == null && !required;
            const level = serverError ? 'danger' : scored && !notInPhoto ? scoreLevel(field.score) : 'none';
            const explanation =
              serverError ?? (notInPhoto ? 'Bu fotoğrafta yok — boş bırakılabilir' : scored ? scoreExplanation(field) : null);
            const example = fieldExample(deviceType.key, definition.key);
            return (
              <div className="field" key={definition.key}>
                <IxFieldLabel htmlFor={inputId} required={required}>
                  {fieldLabel(definition.key, definition.label)}
                </IxFieldLabel>
                <div className="field-row">
                  <IxInput
                    ref={(el) => (inputs.current[definition.key] = el)}
                    id={inputId}
                    className={`field-input${INPUT_STATE[level] ? ` ${INPUT_STATE[level]}` : ''}`}
                    required={required}
                    value={shownValue(definition.key)}
                    placeholder={example && `ör. ${example}`}
                    helperText={level === 'none' ? (explanation ?? undefined) : undefined}
                    warningText={level === 'warning' ? explanation : undefined}
                    invalidText={level === 'danger' ? explanation : undefined}
                    onValueChange={(e) => onChange(definition.key, e.detail)}
                    // Enter on the last field submits: the operator's hands stay on the keyboard.
                    // A held key repeats; only the first press counts.
                    onKeyDown={index === lastIndex ? (e) => e.key === 'Enter' && !e.repeat && submit() : undefined}
                  />
                  {scored && <ScoreBadge score={notInPhoto ? null : field.score} />}
                </div>
              </div>
            );
          })}
        </IxCardContent>
      </IxCard>

      <IxTypography format="body-sm" textColor="secondary">
        {[
          image && `Kaynak: ${image.original.name}`,
          deviceType.mergeKey && `Zorunlu tek alan: ${fieldLabel(deviceType.mergeKey)} — diğerleri boş bırakılabilir`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </IxTypography>

      {!deviceType.mergeKey && (
        // Not a device (the panel label): approved by itself, it records no device and leaves the queue.
        <div className="actions">
          <IxButton className="actions-primary" disabled={!canSubmit || locked} loading={submitting} onClick={submit}>
            Onayla
          </IxButton>
          <IxButton variant="secondary" disabled={!image || reviewed || submitting} onClick={onSkip}>
            Atla
          </IxButton>
        </div>
      )}
      {deviceType.mergeKey && (
        <div className="actions">
          <IxButton className="actions-primary" disabled={!canSubmit || locked} loading={submitting} onClick={submit}>
            Onayla ve kaydet
          </IxButton>
          {/* Skipping never calls the server: the image stays in the pending queue. */}
          {/* Native click on the items: like ix-list-item, an item event is not relied on inside ix-application. */}
          <IxDropdownButton variant="secondary" label="Mevcut cihaza ekle" disabled={!canSubmit || devices.length === 0}>
            {devices.map((device) => (
              <IxDropdownItem
                key={device.id}
                label={[device.mergeKey, device.yellowLabel].filter(Boolean).join(' · ')}
                onClick={() => canSubmit && onAssign(device.id)}
              />
            ))}
          </IxDropdownButton>
          <IxButton variant="secondary" disabled={!image || reviewed || submitting} onClick={onSkip}>
            Atla
          </IxButton>
        </div>
      )}
      {locked && (
        <IxTypography format="body-sm" textColor="warning">
          Bu değerler kaydedilemedi; aynı değerlerle tekrar gönderilmez. Bir değeri düzelt ya da aşağıdaki seçeneklerden
          birini kullan.
        </IxTypography>
      )}
    </>
  );
}

const INPUT_STATE = { warning: 'ix-warning', danger: 'ix-invalid' };
