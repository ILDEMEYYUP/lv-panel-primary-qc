import { IxButton, IxCard, IxSpinner, IxTooltip, IxTypography } from '@siemens/ix-react';
import { formatSize } from '../lib/format.js';
import { deviceTypeLabel } from '../lib/labels.js';
import { IMAGE_STATUS_LABELS } from './StatusPill.jsx';

// The panel's photos as a grid of small square tiles: file names ("WhatsApp Image … (3).jpeg") tell the
// operator nothing, the picture does. A coloured dot in the corner gives the state; the name, type and
// state are in the tooltip. A click (or Enter/Space) selects the photo for the large preview. The grid
// scrolls on its own, so many photos do not make the page longer.
// Rows still being sent or read show a spinner; a rejected photo keeps its reason and its actions in a
// line under the grid, so the operator decides what to do: it is never silently dropped.
export function PhotoList({ rows, selectedKey, onSelect, onRetake, onRemove }) {
  const failed = rows.filter((row) => row.status === 'failed');
  return (
    <>
      <div className="photo-grid" role="listbox" aria-label="Bu panodaki fotoğraflar">
        {rows.map((row) => (
          <PhotoTile key={row.key} row={row} selected={row.key === selectedKey} onSelect={onSelect} />
        ))}
      </div>
      <StatusLegend />
      {failed.map((row) => (
        <div className="photo-failed" key={row.key}>
          <IxTypography format="body-sm" textColor="warning">
            {row.name}: {row.error}
          </IxTypography>
          <span className="photo-actions">
            {row.retake && (
              <IxButton variant="secondary" onClick={() => onRetake(row.key)}>
                Yeniden çek
              </IxButton>
            )}
            <IxButton variant="tertiary" onClick={() => onRemove(row.key)}>
              Kaldır
            </IxButton>
          </span>
        </div>
      ))}
    </>
  );
}

function PhotoTile({ row, selected, onSelect }) {
  const uploaded = row.status === 'uploaded';
  const id = `photo-tile-${row.key}`;
  const state = uploaded ? IMAGE_STATUS_LABELS[row.image.status] ?? IMAGE_STATUS_LABELS.uploaded : null;
  const tooltip = uploaded
    ? `${row.image.original.name} · ${deviceTypeLabel(row.image.deviceType)} · ${state.text}`
    : `${row.name} · ${rowDetail(row)}`;
  const select = () => uploaded && onSelect(row.key);

  // One grid cell holds the tile and its tooltip, so the tooltip does not take a cell of its own.
  return (
    <div className="photo-cell">
      {/* Native click and keys: ix item events are not relied on inside ix-application (see AppShell). */}
      <IxCard
        id={id}
        data-key={row.key}
        className={`photo-tile ${row.status}${selected ? ' selected' : ''}`}
        role="option"
        aria-selected={selected}
        aria-label={tooltip}
        tabIndex={uploaded ? 0 : -1}
        clickable={uploaded}
        selected={selected}
        onClick={select}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), select())}
      >
        <img src={uploaded ? row.image.file.url : row.previewUrl} alt="" loading="lazy" draggable={false} />
        {state && <span className={`status-dot ${state.variant}`} aria-hidden="true" />}
        {['queued', 'uploading', 'reading', 'loading'].includes(row.status) && (
          <span className="photo-tile-busy">
            {row.status === 'queued' ? <IxTypography format="body-sm">Sırada</IxTypography> : <IxSpinner size="sm" />}
          </span>
        )}
      </IxCard>
      <IxTooltip for={`#${CSS.escape(id)}`}>{tooltip}</IxTooltip>
    </div>
  );
}

// The dot colours in words, once, under the grid.
function StatusLegend() {
  return (
    <div className="status-legend">
      {Object.values(IMAGE_STATUS_LABELS).map(({ variant, text }) => (
        <span key={variant}>
          <span className={`status-dot inline ${variant}`} aria-hidden="true" />
          <IxTypography format="body-sm" textColor="secondary" className="inline-text">
            {text}
          </IxTypography>
        </span>
      ))}
    </div>
  );
}

function rowDetail(row) {
  if (row.status === 'loading') return 'Yükleniyor…';
  if (row.status === 'queued') return `Sırada · ${formatSize(row.size)}`;
  if (row.status === 'uploading') return `Gönderiliyor · ${formatSize(row.size)}`;
  if (row.status === 'reading') return 'Okunuyor… bir dakika kadar sürebilir';
  return row.error;
}
