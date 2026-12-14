import { IxButton, IxList, IxListItem, IxPill, IxSpinner, IxTypography } from '@siemens/ix-react';
import { formatSize } from '../lib/format.js';
import { deviceTypeLabel } from '../lib/labels.js';

// Photos uploaded to the current panel, as a compact strip of fixed height that scrolls on its own, so the
// large preview above it stays in view. A rejected photo stays in the list with its reason so the operator
// decides what to do; it is never silently dropped.
export function PhotoList({ rows, selectedKey, onSelect, onRetake, onRemove }) {
  return (
    <IxList className="photo-strip" variant="filled" itemGap="sm">
      {rows.map((row) =>
        row.status === 'uploaded' ? (
          <IxListItem
            key={row.key}
            data-key={row.key}
            active
            selected={row.key === selectedKey}
            // Native events, not itemClick: iX 6.1 drops itemClick when any ancestor has a tabindex, and
            // ix-application's own <main tabindex="-1"> is one. The item handles Enter/Space itself without
            // a click, so the keys are listened to as well.
            onClick={() => onSelect(row.key)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(row.key)}
          >
            <span className="photo-row">
              <Thumbnail src={row.image.file.url} />
              <PhotoText
                name={row.image.original.name}
                detail={`${deviceTypeLabel(row.image.deviceType)} · ${formatSize(row.image.original.size)}`}
              />
              <StatusPill status={row.image.status} />
            </span>
          </IxListItem>
        ) : (
          <IxListItem key={row.key}>
            <span className="photo-row">
              <Thumbnail src={row.previewUrl} />
              <PhotoText name={row.name} detail={rowDetail(row)} detailColor={row.status === 'failed' ? 'warning' : 'secondary'} />
              {['uploading', 'reading', 'loading'].includes(row.status) && <IxSpinner size="sm" />}
            </span>
            {row.status === 'failed' && (
              <span slot="action" className="photo-actions">
                {row.retake && (
                  <IxButton variant="secondary" onClick={() => onRetake(row.key)}>
                    Yeniden çek
                  </IxButton>
                )}
                <IxButton variant="tertiary" onClick={() => onRemove(row.key)}>
                  Kaldır
                </IxButton>
              </span>
            )}
          </IxListItem>
        ),
      )}
    </IxList>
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
  if (row.status === 'queued') return `Sırada · ${formatSize(row.size)}`;
  if (row.status === 'uploading') return `Gönderiliyor · ${formatSize(row.size)}`;
  if (row.status === 'reading') return 'Okunuyor… bir dakika kadar sürebilir';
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
