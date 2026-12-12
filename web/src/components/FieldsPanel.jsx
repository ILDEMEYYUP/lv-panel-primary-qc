import { IxButton, IxFieldLabel, IxInput, IxTypography } from '@siemens/ix-react';
import { deviceTypeLabel, fieldLabel } from '../lib/labels.js';
import { scoreExplanation, scoreLevel } from '../lib/score.js';
import { ScoreBadge } from './ScoreBadge.jsx';

// Every field stays editable whatever its score; the score only picks the colour and the
// explanation line under the value.
export function FieldsPanel({ image, values, onChange }) {
  return (
    <>
      <div className="column-title">
        <IxTypography format="h4">Okunan alanlar</IxTypography>
        <IxTypography format="body-sm" textColor="secondary">
          {deviceTypeLabel(image.deviceType)}
        </IxTypography>
      </div>

      <div className="card fields">
        {image.fields.map((field) => {
          const level = scoreLevel(field.confidence);
          const explanation = scoreExplanation(field);
          const inputId = `field-${field.key}`;
          return (
            <div className="field" key={field.key}>
              <IxFieldLabel htmlFor={inputId}>{fieldLabel(field.key, field.label)}</IxFieldLabel>
              <div className="field-row">
                <IxInput
                  id={inputId}
                  className={`field-input${INPUT_STATE[level] ? ` ${INPUT_STATE[level]}` : ''}`}
                  value={values[field.key] ?? field.value ?? ''}
                  helperText={level === 'none' ? explanation : undefined}
                  warningText={level === 'warning' ? explanation : undefined}
                  invalidText={level === 'danger' ? explanation : undefined}
                  onValueChange={(e) => onChange(field.key, e.detail)}
                />
                <ScoreBadge confidence={field.confidence} />
              </div>
            </div>
          );
        })}
      </div>

      <IxTypography format="body-sm" textColor="secondary">
        Kaynak: {image.original.name} · birleştirme anahtarı ID No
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
        Onay servisi henüz hazır değil; düzeltilen değerler şimdilik kaydedilmez.
      </IxTypography>
    </>
  );
}

const INPUT_STATE = { warning: 'ix-warning', danger: 'ix-invalid' };
