import { IxButton, IxFieldLabel, IxInput, IxTypography } from '@siemens/ix-react';
import { deviceTypeLabel, fieldExample, fieldLabel } from '../lib/labels.js';
import { scoreExplanation, scoreLevel } from '../lib/score.js';
import { ScoreBadge } from './ScoreBadge.jsx';

// The form always follows the selected device type's definition from the API. With a photo
// selected, its extracted values and scores fill the form; without one, values are typed by hand.
// Every field stays editable whatever its score; the score only picks the colour and the
// explanation line under the value.
export function FieldsPanel({ deviceType, image, values, onChange }) {
  const extracted = new Map(image?.fields.map((f) => [f.key, f]));
  // Scores exist only once the photo has been read; until then one note replaces a per-field line.
  const scored = !!image?.fields.some((f) => f.confidence != null);

  return (
    <>
      <div className="column-title">
        <IxTypography format="h4">{image ? 'Okunan alanlar' : 'Alanlar'}</IxTypography>
        <IxTypography format="body-sm" textColor="secondary">
          {deviceTypeLabel(deviceType.key, deviceType.label)}
        </IxTypography>
      </div>

      {!scored && (
        <IxTypography format="body-sm" textColor="secondary">
          {image
            ? 'Bu fotoğraf için otomatik okuma yok — değerleri elle gir.'
            : 'Fotoğraf seçilmedi — fotoğraf yükle veya değerleri elle gir.'}
        </IxTypography>
      )}

      <div className="card fields">
        {deviceType.fields.map((definition) => {
          const field = extracted.get(definition.key) ?? { ...definition, value: null, confidence: null };
          const level = scoreLevel(field.confidence);
          const explanation = scored ? scoreExplanation(field) : null;
          const inputId = `field-${definition.key}`;
          const required = definition.key === deviceType.mergeKey;
          const example = fieldExample(deviceType.key, definition.key);
          return (
            <div className="field" key={definition.key}>
              <IxFieldLabel htmlFor={inputId} required={required}>
                {fieldLabel(definition.key, definition.label)}
              </IxFieldLabel>
              <div className="field-row">
                <IxInput
                  id={inputId}
                  className={`field-input${scored && INPUT_STATE[level] ? ` ${INPUT_STATE[level]}` : ''}`}
                  required={required}
                  value={values[definition.key] ?? field.value ?? ''}
                  placeholder={example && `ör. ${example}`}
                  helperText={level === 'none' ? (explanation ?? undefined) : undefined}
                  warningText={level === 'warning' ? explanation : undefined}
                  invalidText={level === 'danger' ? explanation : undefined}
                  onValueChange={(e) => onChange(definition.key, e.detail)}
                />
                {scored && <ScoreBadge confidence={field.confidence} />}
              </div>
            </div>
          );
        })}
      </div>

      <IxTypography format="body-sm" textColor="secondary">
        {[
          image && `Kaynak: ${image.original.name}`,
          deviceType.mergeKey && `Birleştirme anahtarı: ${fieldLabel(deviceType.mergeKey)}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </IxTypography>

      <div className="actions">
        <IxButton className="actions-primary" disabled>
          Onayla ve kaydet
        </IxButton>
        <IxButton variant="secondary" disabled>
          Atla
        </IxButton>
      </div>
      <IxTypography format="body-sm" textColor="secondary">
        Onay servisi henüz hazır değil; girilen değerler şimdilik kaydedilmez.
      </IxTypography>
    </>
  );
}

const INPUT_STATE = { warning: 'ix-warning', danger: 'ix-invalid' };
