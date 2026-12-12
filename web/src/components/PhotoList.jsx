import { IxButton, IxPill, IxSpinner, IxTypography } from '@siemens/ix-react';
import { formatSize } from '../lib/format.js';
import { deviceTypeLabel } from '../lib/labels.js';

// Photos uploaded to the current panel. A rejected photo stays in the list with its reason so
// the operator decides what to do; it is never silently dropped.
export function PhotoList({ rows, selectedKey, onSelect, onRetake, onRemove }) {
  return (
    <ul className="photo-list">
      {rows.map((row) => (
        <li key={row.key}>
          {row.status === 'uploaded' ? (
            <button
              type="button"
              className={`photo-row${row.key === selectedKey ? ' selected' : ''}`}
              aria-pressed={row.key === selectedKey}
              onClick={() => onSelect(row.key)}
            >
              <Thumbnail src={row.image.file.url} />
              <PhotoText
                name={row.image.original.name}
                detail={`${deviceTypeLabel(row.image.deviceType)} · ${formatSize(row.image.original.size)}`}
              />
              <StatusPill status={row.image.status} />
            </button>
          ) : (
            <div className={`photo-row ${row.status}`}>
              <Thumbnail src={row.previewUrl} />
              <PhotoText name={row.name} detail={rowDetail(row)} detailColor={row.status === 'failed' ? 'warning' : 'secondary'} />
              {row.status === 'uploading' || row.status === 'loading' ? (
                <IxSpinner size="sm" />
              ) : row.status === 'failed' ? (
                <div className="photo-actions">
                  {row.retake && (
                    <IxButton variant="secondary" onClick={() => onRetake(row.key)}>
                      Yeniden çek
                    </IxButton>
                  )}
                  <IxButton variant="tertiary" onClick={() => onRemove(row.key)}>
                    Kaldır
                  </IxButton>
                </div>
              ) : null}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

// Mirrors images.status on the server: uploaded → extracted → reviewed.
const STATUS_PILLS = {
  uploaded: { variant: 'neutral', text: 'yüklendi' },
  extracted: { variant: 'warning', text: 'okundu · onay bekliyor' },
  reviewed: { variant: 'success', text: 'onaylandı' },
};

export function StatusPill({ status }) {
  const pill = STATUS_PILLS[status] ?? STATUS_PILLS.uploaded;
  return <IxPill variant={pill.variant}>{pill.text}</IxPill>;
}

function rowDetail(row) {
  if (row.status === 'loading') return 'Yükleniyor…';
  if (row.status === 'uploading') return `Gönderiliyor · ${formatSize(row.size)}`;
  return row.error;
}

function Thumbnail({ src }) {
  return <span className="photo-thumb">{src && <img src={src} alt="" loading="lazy" />}</span>;
}

function PhotoText({ name, detail, detailColor = 'secondary' }) {
  return (
    <span className="photo-text">
      <IxTypography className="photo-name">{name}</IxTypography>
      <IxTypography format="body-sm" textColor={detailColor}>
        {detail}
      </IxTypography>
    </span>
  );
}
