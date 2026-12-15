import { IxContent, IxContentHeader, IxEmptyState, IxIcon, IxMessageBar, IxSpinner } from '@siemens/ix-react';
import { iconChevronRightSmall, iconSuccess } from '@siemens/ix-icons/icons';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { getPendingImages } from '../api/images.js';
import { StatusPill } from '../components/StatusPill.jsx';
import { formatDateTime } from '../lib/format.js';
import { deviceTypeLabel, errorText } from '../lib/labels.js';
import { panelPath } from '../lib/routes.js';

// Images still waiting for review across all orders, newest first. Operators leave records
// half-finished; without this queue they are lost. A row opens its panel with that image selected.
export function PendingPage() {
  const navigate = useNavigate();
  const [images, setImages] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    getPendingImages()
      .then(setImages)
      .catch((err) => setError(`Onay bekleyenler alınamadı: ${errorText(err)}`));
  }, []);

  const open = (image) =>
    navigate(panelPath({ orderNo: image.orderNo, panelNo: image.panelNo, imageId: image.id, from: 'pending' }));

  return (
    <IxContent>
      <IxContentHeader slot="header" headerTitle="Onay bekleyenler" />

      {error && (
        <IxMessageBar type="danger" className="page-message" onClosedChange={() => setError(null)}>
          {error}
        </IxMessageBar>
      )}

      {images === null ? (
        !error && (
          <div className="loading">
            <IxSpinner />
          </div>
        )
      ) : images.length === 0 ? (
        <IxEmptyState icon={iconSuccess} header="Onay bekleyen fotoğraf yok" description="Tüm fotoğraflar onaylandı." />
      ) : (
        <div className="table-wrap">
          <table className="ix-table data-table">
            <thead>
              <tr>
                <th>Fotoğraf</th>
                <th>Cihaz türü</th>
                <th>Sipariş · pano</th>
                <th>Yüklendi</th>
                <th>Durum</th>
                <th aria-label="Aç" />
              </tr>
            </thead>
            <tbody>
              {images.map((image) => {
                // An image uploaded without a panel has no workspace to open.
                const openable = image.orderNo && image.panelNo;
                return (
                  <tr
                    key={image.id}
                    className={openable ? 'clickable' : undefined}
                    tabIndex={openable ? 0 : undefined}
                    onClick={openable ? () => open(image) : undefined}
                    onKeyDown={openable ? (e) => e.key === 'Enter' && open(image) : undefined}
                  >
                    <td>
                      <span className="cell-with-thumb">
                        <img className="table-thumb" src={image.file.url} alt="" loading="lazy" />
                        {image.original.name}
                      </span>
                    </td>
                    <td>{deviceTypeLabel(image.deviceType)}</td>
                    <td className="code">{openable ? `${image.orderNo} · ${image.panelNo}` : 'panosuz'}</td>
                    <td>{formatDateTime(image.createdAt)}</td>
                    <td>
                      <StatusPill status={image.status} />
                    </td>
                    {/* The chevron and the hover say the row opens something. */}
                    <td className="num">
                      {openable && (
                        <span className="open-hint">
                          Aç <IxIcon name={iconChevronRightSmall} size="16" />
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </IxContent>
  );
}
