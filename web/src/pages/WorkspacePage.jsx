import {
  IxContent,
  IxContentHeader,
  IxMessageBar,
  IxSelect,
  IxSelectItem,
  IxTypography,
  IxUpload,
} from '@siemens/ix-react';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { getDeviceTypes, getImage, uploadImage } from '../api/images.js';
import { FieldsPanel } from '../components/FieldsPanel.jsx';
import { PhotoList } from '../components/PhotoList.jsx';
import { deviceTypeLabel, isQualityRejection, uploadErrorText } from '../lib/labels.js';
import { addPanelImageId, loadPanelImageIds, removePanelImageId } from '../lib/storage.js';

const DEFAULT_DEVICE_TYPE = 'circuit_breaker';

// Upload on the left, extracted fields on the right: the operator uploads a photo, sees the
// result beside it, corrects it and moves on to the next device without leaving the page.
export function WorkspacePage() {
  const { orderNo, panelNo } = useParams();

  const [deviceTypes, setDeviceTypes] = useState([]);
  const [deviceType, setDeviceType] = useState(DEFAULT_DEVICE_TYPE);
  const [rows, setRows] = useState([]);
  const [selectedKey, setSelectedKey] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [error, setError] = useState(null);

  const retakeInput = useRef(null);
  const retakeKey = useRef(null);
  const previewUrls = useRef(new Set());

  useEffect(() => {
    getDeviceTypes()
      .then(setDeviceTypes)
      .catch((err) => setError(`Cihaz türleri alınamadı: ${uploadErrorText(err)}`));
  }, []);

  // Reload the photos this browser uploaded for the panel (see storage.js for why).
  useEffect(() => {
    let cancelled = false;
    const ids = loadPanelImageIds(orderNo, panelNo);
    setRows(ids.map((id) => ({ key: id, status: 'loading', name: 'Fotoğraf' })));
    setSelectedKey(null);
    setDrafts({});

    Promise.allSettled(ids.map((id) => getImage(id))).then((results) => {
      if (cancelled) return;
      const loaded = [];
      results.forEach((result, i) => {
        if (result.status === 'fulfilled') {
          loaded.push({ key: ids[i], status: 'uploaded', image: result.value });
        } else if (result.reason.status === 404) {
          removePanelImageId(orderNo, panelNo, ids[i]);
        } else {
          setError(`Bazı fotoğraflar alınamadı: ${uploadErrorText(result.reason)}`);
        }
      });
      setRows(loaded);
      setSelectedKey(loaded[0]?.key ?? null);
      if (loaded[0]) setDeviceType(loaded[0].image.deviceType);
    });
    return () => {
      cancelled = true;
    };
  }, [orderNo, panelNo]);

  useEffect(() => {
    const urls = previewUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const uploading = rows.some((row) => row.status === 'uploading');
  const uploadedCount = rows.filter((row) => row.status === 'uploaded').length;
  const selected = rows.find((row) => row.key === selectedKey && row.status === 'uploaded');
  const typeDefinition = deviceTypes.find((type) => type.key === deviceType);
  // Values typed without a photo are kept per device type, so switching types does not mix them.
  const draftKey = selected ? selected.key : `manual:${deviceType}`;

  function updateRow(key, patch) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  // Uploads run one at a time so the list fills in the order the files were chosen.
  // `replaceKey` is the failed row a retake replaces in place.
  async function uploadFiles(files, replaceKey) {
    for (const file of files) {
      const key = crypto.randomUUID();
      const previewUrl = URL.createObjectURL(file);
      previewUrls.current.add(previewUrl);
      const row = { key, status: 'uploading', name: file.name, size: file.size, previewUrl };

      setRows((current) =>
        replaceKey ? current.map((r) => (r.key === replaceKey ? row : r)) : [row, ...current],
      );
      replaceKey = null;

      try {
        const image = await uploadImage({ file, deviceType, orderNo, panelNo });
        addPanelImageId(orderNo, panelNo, image.id);
        updateRow(key, { status: 'uploaded', image });
        setSelectedKey(key);
      } catch (err) {
        updateRow(key, { status: 'failed', error: uploadErrorText(err), retake: isQualityRejection(err) });
      }
    }
  }

  function startRetake(key) {
    retakeKey.current = key;
    retakeInput.current.value = '';
    retakeInput.current.click();
  }

  // A photo always belongs to one device type; selecting it switches the form to that type.
  function selectPhoto(key) {
    const row = rows.find((r) => r.key === key);
    setSelectedKey(key);
    if (row?.image) setDeviceType(row.image.deviceType);
  }

  function changeDeviceType(type) {
    setDeviceType(type);
    if (selected && selected.image.deviceType !== type) setSelectedKey(null);
  }

  function removeRow(key) {
    setRows((current) => current.filter((row) => row.key !== key));
  }

  function changeField(fieldKey, value) {
    setDrafts((current) => ({
      ...current,
      [draftKey]: { ...current[draftKey], [fieldKey]: value },
    }));
  }

  return (
    <IxContent>
      <IxContentHeader slot="header" headerSubtitle={`Sipariş ${orderNo}`} headerTitle={`Pano ${panelNo}`} />

      {error && (
        <IxMessageBar type="danger" className="page-message" onClosedChange={() => setError(null)}>
          {error}
        </IxMessageBar>
      )}

      <div className="workspace">
        <section className="workspace-column">
          <IxTypography format="h4">Fotoğraf yükle</IxTypography>

          <IxSelect
            label="Cihaz türü"
            value={deviceType}
            disabled={uploading}
            onValueChange={(e) => e.detail && changeDeviceType(e.detail)}
          >
            {deviceTypes.map((type) => (
              <IxSelectItem key={type.key} value={type.key} label={deviceTypeLabel(type.key, type.label)} />
            ))}
          </IxSelect>

          <IxUpload
            accept=".jpg,.jpeg,.png"
            multiple
            disabled={deviceTypes.length === 0}
            state={uploading ? 'LOADING' : 'SELECT_FILE'}
            selectFileText="Fotoğrafı buraya sürükle · JPG, JPEG veya PNG · birden fazla seçilebilir"
            loadingText="Yükleniyor…"
            i18nUploadFile="Dosya seç"
            i18nUploadDisabled="Cihaz türleri yüklenmeden fotoğraf yüklenemez."
            onFilesChanged={(e) => uploadFiles(e.detail)}
          />
          <input
            ref={retakeInput}
            type="file"
            accept="image/jpeg,image/png"
            capture="environment"
            hidden
            onChange={(e) => e.target.files[0] && uploadFiles([e.target.files[0]], retakeKey.current)}
          />

          <IxTypography format="h5">Bu panoda yüklenenler ({uploadedCount})</IxTypography>
          {rows.length > 0 ? (
            <PhotoList
              rows={rows}
              selectedKey={selectedKey}
              onSelect={selectPhoto}
              onRetake={startRetake}
              onRemove={removeRow}
            />
          ) : (
            <IxTypography textColor="secondary">Bu panoya henüz fotoğraf yüklenmedi.</IxTypography>
          )}
        </section>

        <section className="workspace-column">
          {typeDefinition && (
            <FieldsPanel
              key={draftKey}
              deviceType={typeDefinition}
              image={selected?.image}
              values={drafts[draftKey] ?? {}}
              onChange={changeField}
            />
          )}
        </section>
      </div>
    </IxContent>
  );
}
