import { IxButton, IxCard, IxCardContent, IxFieldLabel, IxInput, IxTypography } from '@siemens/ix-react';
import { useRef } from 'react';
import { groupApproval } from '../lib/deviceGroup.js';
import { deviceTypeLabel, fieldExample, fieldLabel } from '../lib/labels.js';
import { scoreExplanation, scoreLevel } from '../lib/score.js';
import { ScoreBadge } from './ScoreBadge.jsx';
import { StepHeader } from './StepHeader.jsx';

// The photos of one upload batch as one device: every field once, with the photo its value came from. The
// mark next to a value ("2/3" and the photo) opens that photo on the left, so where the ID No came from is
// checked with one click. Photos that read a field differently are a conflict the operator settles by choosing
// one reading (or typing the value); approving is held until then. One approval records the device and takes
// every photo of the group off the queue.
export function GroupFieldsPanel({
  group,
  merged,
  deviceType,
  edits,
  onChange,
  fieldErrors,
  selectedKey,
  onShowPhoto,
  submitting,
  locked,
  onSubmit,
  onSkip,
}) {
  const inputs = useRef({});
  const count = group.members.length;
  const shownValue = (entry) => edits[entry.key] ?? entry.value ?? '';
  const unresolved = groupApproval(merged, edits).unresolved;

  // Values are read from the inputs themselves (see FieldsPanel: the last keystrokes of fast typing or a
  // barcode scanner may not be in state yet). A conflict counts as settled only once a value is chosen or typed.
  const collectEdits = () =>
    Object.fromEntries(
      merged.map((entry) => {
        const typed = inputs.current[entry.key]?.value ?? shownValue(entry);
        const untouched = edits[entry.key] === undefined && typed === (entry.value ?? '');
        return [entry.key, untouched ? undefined : typed];
      }),
    );
  const canSubmit = !submitting && !locked;
  const submit = () => {
    if (!canSubmit) return;
    const approval = groupApproval(merged, collectEdits());
    if (approval.unresolved.length > 0) return;
    onSubmit(approval);
  };
  const lastIndex = merged.length - 1;

  return (
    <>
      <StepHeader
        step={2}
        title="Birleşik cihaz"
        description={`Birlikte yüklenen ${count} fotoğraf tek cihaz olarak okundu. Her değerin yanındaki kare, değerin geldiği fotoğrafı açar.`}
      >
        <IxTypography format="body-sm" textColor="secondary">
          {deviceTypeLabel(deviceType.key, deviceType.label)}
        </IxTypography>
      </StepHeader>

      <div className="group-strip" aria-label="Gruptaki fotoğraflar">
        {group.members.map((member) => (
          <SourceMark
            key={member.row.key}
            member={member}
            selected={member.row.key === selectedKey}
            onClick={() => onShowPhoto(member.row.key)}
          />
        ))}
      </div>

      <IxCard>
        <IxCardContent className="fields">
          {merged.map((entry, index) => {
            const definition = deviceType.fields.find((f) => f.key === entry.key);
            const inputId = `group-field-${entry.key}`;
            const required = entry.key === deviceType.mergeKey;
            const edited = edits[entry.key] !== undefined && edits[entry.key] !== (entry.value ?? '');
            const serverError = fieldErrors?.[entry.key];
            const level = serverError
              ? 'danger'
              : entry.conflict && !edited
                ? 'warning'
                : entry.missing || edited
                  ? 'none'
                  : scoreLevel(entry.score);
            const explanation =
              serverError ??
              (entry.conflict && !edited
                ? 'Kareler farklı okudu — doğru olanı seç'
                : entry.missing && !edited
                  ? required
                    ? 'Bu karelerde yok — değeri elle gir'
                    : 'Bu karelerde yok — boş bırakılabilir'
                  : !edited && !entry.missing
                    ? scoreExplanation(entry)
                    : null);
            const example = fieldExample(deviceType.key, entry.key);
            return (
              <div className="field" key={entry.key}>
                <IxFieldLabel htmlFor={inputId} required={required}>
                  {fieldLabel(entry.key, definition?.label)}
                </IxFieldLabel>
                <div className="field-row">
                  <IxInput
                    ref={(el) => (inputs.current[entry.key] = el)}
                    id={inputId}
                    className={`field-input${INPUT_STATE[level] ? ` ${INPUT_STATE[level]}` : ''}`}
                    required={required}
                    value={shownValue(entry)}
                    placeholder={example && `ör. ${example}`}
                    helperText={level === 'none' || level === 'success' ? (explanation ?? undefined) : undefined}
                    warningText={level === 'warning' ? explanation : undefined}
                    invalidText={level === 'danger' ? explanation : undefined}
                    onValueChange={(e) => onChange(entry.key, e.detail)}
                    onKeyDown={index === lastIndex ? (e) => e.key === 'Enter' && !e.repeat && submit() : undefined}
                  />
                  {!entry.conflict && !entry.missing && !edited && <ScoreBadge score={entry.score} />}
                  {!entry.conflict && entry.source && !edited && (
                    <SourceMark
                      member={entry.source}
                      selected={entry.source.row.key === selectedKey}
                      onClick={() => onShowPhoto(entry.source.row.key)}
                    />
                  )}
                </div>
                {entry.conflict && (
                  <div className="group-options">
                    {entry.options.map((option) => (
                      <span className="group-option" key={option.value}>
                        <IxButton
                          variant={edits[entry.key] === option.value ? 'primary' : 'secondary'}
                          onClick={() => onChange(entry.key, option.value)}
                        >
                          <span className="code">{option.value}</span>
                        </IxButton>
                        <ScoreBadge score={option.score} />
                        <SourceMark
                          member={option.source}
                          selected={option.source.row.key === selectedKey}
                          onClick={() => onShowPhoto(option.source.row.key)}
                        />
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </IxCardContent>
      </IxCard>

      <div className="actions">
        <IxButton
          className="actions-primary"
          disabled={!canSubmit || unresolved.length > 0}
          loading={submitting}
          onClick={submit}
        >
          Onayla ve kaydet · {count} fotoğraf
        </IxButton>
        {/* Skipping never calls the server: the photos stay in the pending queue. */}
        <IxButton variant="secondary" disabled={submitting} onClick={onSkip}>
          Atla
        </IxButton>
      </div>
      {unresolved.length > 0 && (
        <IxTypography format="body-sm" textColor="warning">
          Onaydan önce kareler arasında farklı okunan alanları seç: {unresolved.map((key) => fieldLabel(key)).join(', ')}
        </IxTypography>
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

// The photo a value came from: its thumbnail and its number in the group. A click opens it on the left.
function SourceMark({ member, selected, onClick }) {
  const name = member.row.image.original.name;
  return (
    <IxButton
      variant="tertiary"
      className={`source-mark${selected ? ' selected' : ''}`}
      aria-label={`Kaynak fotoğraf ${member.label}: ${name} — solda göster`}
      title={`Kaynak: ${member.label} · ${name}`}
      onClick={onClick}
    >
      <img src={member.row.image.file.url} alt="" draggable={false} />
      {member.label}
    </IxButton>
  );
}

const INPUT_STATE = { warning: 'ix-warning', danger: 'ix-invalid' };
