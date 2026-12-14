import {
  IxButton,
  IxContent,
  IxContentHeader,
  IxEmptyState,
  IxMessageBar,
  IxSelect,
  IxSelectItem,
  IxSpinner,
  IxTypography,
  IxUpload,
  showToast,
} from '@siemens/ix-react';
import { iconImage, iconSearch } from '@siemens/ix-icons/icons';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { commitDevice } from '../api/devices.js';
import { getDeviceTypes, getImage, uploadImage } from '../api/images.js';
import { getPanel, listPanelDevices, listPanelImages } from '../api/orders.js';
import { DevicesPanel } from '../components/DevicesPanel.jsx';
import { FieldsPanel } from '../components/FieldsPanel.jsx';
import { PageBreadcrumb } from '../components/PageBreadcrumb.jsx';
import { PhotoList } from '../components/PhotoList.jsx';
import { PhotoViewer } from '../components/PhotoViewer.jsx';
import { StepHeader } from '../components/StepHeader.jsx';
import {
  deviceTypeLabel,
  errorText,
  extractionErrorText,
  fieldErrorText,
  fieldLabel,
  isQualityRejection,
} from '../lib/labels.js';
import { notifyPendingChanged } from '../lib/pending.js';
import { orderPath, panelPath } from '../lib/routes.js';

const DEFAULT_DEVICE_TYPE = 'circuit_breaker';

// Upload on the left, extracted fields on the right: the operator uploads a photo, sees the
// result beside it, corrects it and moves on to the next device without leaving the page.
export function WorkspacePage() {
  const { orderNo, panelNo } = useParams();
  const navigate = useNavigate();
  // ?image=<id> opens the workspace with that image selected (e.g. from the pending queue).
  const [searchParams] = useSearchParams();
  const requestedImageId = searchParams.get('image');
  // Opened from the pending list: the page says so and links back.
  const [fromPending, setFromPending] = useState(searchParams.get('from') === 'pending');

  const [deviceTypes, setDeviceTypes] = useState([]);
  const [deviceType, setDeviceType] = useState(DEFAULT_DEVICE_TYPE);
  const [panel, setPanel] = useState(null);
  // The order or panel is not registered: nothing can be uploaded to it.
  const [notFound, setNotFound] = useState(null);
  const [rows, setRows] = useState(null);
  // Devices recorded in this panel; refreshed after every approval.
  const [devices, setDevices] = useState([]);
  const [selectedKey, setSelectedKey] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  // Outcome of the last approval: saved values and conflicts, or a device found in another panel.
  const [result, setResult] = useState(null);
  // The conflict whose incoming value is being written ("Yeniyi yaz").
  const [resolvingKey, setResolvingKey] = useState(null);
  const [moveConflict, setMoveConflict] = useState(null);
  // Photos stored but not read automatically: the operator types their values.
  const [unread, setUnread] = useState([]);
  // Panel label photos whose read order/panel number the operator has confirmed as wrong.
  const [dismissedMismatches, setDismissedMismatches] = useState(new Set());

  const retakeInput = useRef(null);
  const retakeKey = useRef(null);
  const previewUrls = useRef(new Set());

  useEffect(() => {
    getDeviceTypes()
      .then(setDeviceTypes)
      .catch((err) => setError(`Cihaz türleri alınamadı: ${errorText(err)}`));
  }, []);

  // Orders and panels are registered beforehand; an unknown one (404) is shown as such, not created.
  useEffect(() => {
    let cancelled = false;
    setPanel(null);
    setNotFound(null);
    setRows(null);
    setSelectedKey(null);
    setDrafts({});
    setDevices([]);

    Promise.all([getPanel(orderNo, panelNo), listPanelImages(orderNo, panelNo), listPanelDevices(orderNo, panelNo)])
      .then(([p, images, panelDevices]) => {
        if (cancelled) return;
        setPanel(p);
        setDevices(panelDevices);
        setRows(images.map((image) => ({ key: image.id, status: 'uploaded', image, uploadBatch: image.uploadBatch })));
        const initial = images.find((image) => image.id === requestedImageId) ?? images[0];
        if (initial) {
          setSelectedKey(initial.id);
          setDeviceType(initial.deviceType);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setRows([]);
        if (err.status === 404) setNotFound(errorText(err));
        else setError(`Pano alınamadı: ${errorText(err)}`);
      });
    return () => {
      cancelled = true;
    };
    // requestedImageId only picks the initial selection; it must not reload the panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderNo, panelNo]);

  // A photo asked for by the URL (e.g. from the pending list) is scrolled to inside the strip once the list
  // is there. Only the strip scrolls, not the page: the notice and the large preview stay at the top.
  const scrolledTo = useRef(null);
  useEffect(() => {
    if (!requestedImageId || scrolledTo.current === requestedImageId || selectedKey !== requestedImageId) return;
    const item = document.querySelector(`ix-list-item[data-key="${CSS.escape(requestedImageId)}"]`);
    if (!item) return;
    scrolledTo.current = requestedImageId;
    // ix-list scrolls an element inside its shadow root; without it, fall back to scrolling the page.
    const scroller = item.closest('ix-list')?.shadowRoot?.querySelector('.list');
    if (scroller) scroller.scrollTop += item.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    else item.scrollIntoView({ block: 'nearest' });
  });

  useEffect(() => {
    const urls = previewUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const loading = rows === null;
  const uploading = !!rows?.some((row) => ['queued', 'uploading', 'reading'].includes(row.status));
  const uploadedCount = rows?.filter((row) => row.status === 'uploaded').length ?? 0;
  const awaitingCount = rows?.filter((row) => row.status === 'uploaded' && row.image.status !== 'reviewed').length ?? 0;
  const selected = rows?.find((row) => row.key === selectedKey && row.status === 'uploaded');
  const typeDefinition = deviceTypes.find((type) => type.key === deviceType);
  const mismatches =
    selected && !dismissedMismatches.has(selected.image.id) ? (selected.image.labelMismatches ?? []) : [];
  // Values typed without a photo are kept per device type, so switching types does not mix them.
  const draftKey = selected ? selected.key : `manual:${deviceType}`;

  // Uploads finish seconds later; by then the operator may have started typing. The latest
  // selection and drafts are read from here, not from the closure of when the upload started.
  const latest = useRef({});
  latest.current = { selectedKey, drafts, draftKey, rows: rows ?? [] };

  // A finished upload is selected unless that would hide unsaved edits of another photo.
  // Values typed with no photo selected belong to the photo that was being uploaded: they move to it.
  function selectUploaded(key) {
    const { selectedKey: current, drafts: currentDrafts, draftKey: currentDraftKey } = latest.current;
    const typed = currentDrafts[currentDraftKey];
    const hasEdits = typed && Object.values(typed).some((v) => v !== undefined);
    if (current && current !== key && hasEdits) return;
    if (!current && hasEdits) {
      setDrafts((d) => ({ ...d, [key]: typed, [currentDraftKey]: undefined }));
    }
    setSelectedKey(key);
  }

  // The form's current values, read from its inputs (FieldsPanel); null while nothing can be approved.
  const collectFields = useRef(null);
  // The one path for adding the selected photo to a chosen device: the dropdown next to the approve
  // button and the link in the devices table both call it.
  // An ID No suggested by the upload batch belongs to that batch's device: it is not sent when the
  // operator picks another device (it would be refused as a different ID No).
  const assignTo = (deviceId) => {
    if (!collectFields.current) return;
    const fields = collectFields.current();
    const key = typeDefinition?.mergeKey;
    const suggested = selected?.image.fields.find((f) => f.key === key && f.inferred);
    if (suggested && fields[key] === suggested.value) fields[key] = '';
    approve(fields, { deviceId });
  };

  // Each upload of a batch can change the ID No suggested to the batch's other photos (the server looks at
  // the whole batch again), so their records are read again. A failed read keeps what is shown.
  function refreshBatch(uploadBatch, exceptKey) {
    const others = latest.current.rows.filter(
      (r) => r.uploadBatch === uploadBatch && r.key !== exceptKey && r.status === 'uploaded',
    );
    for (const row of others) {
      getImage(row.image.id)
        .then((image) => updateRow(row.key, { image }))
        .catch(() => {});
    }
  }

  // A failed refresh keeps the last list; the approval itself already succeeded.
  function refreshDevices() {
    listPanelDevices(orderNo, panelNo)
      .then(setDevices)
      .catch(() => {});
  }

  function updateRow(key, patch) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  // Every chosen file gets its row at once ("sırada"); the files are then sent and read one at a time, in
  // the order chosen, so each row shows its own state. A failure stays on its row and the queue carries on.
  // Files chosen while a batch is running join the end of the queue. `replaceKey` is the failed row a
  // retake replaces in place.
  const uploadQueue = useRef(Promise.resolve());
  function uploadFiles(files, replaceKey) {
    // A retake stays in the batch of the row it replaces.
    const uploadBatch = (replaceKey && rows.find((r) => r.key === replaceKey)?.uploadBatch) || crypto.randomUUID();
    const batch = [...files].map((file) => {
      const previewUrl = URL.createObjectURL(file);
      previewUrls.current.add(previewUrl);
      return { key: crypto.randomUUID(), file, previewUrl, deviceType, uploadBatch };
    });
    const queued = batch.map(({ key, file, previewUrl }) => ({
      key,
      status: 'queued',
      name: file.name,
      size: file.size,
      previewUrl,
      uploadBatch,
    }));
    setRows((current) =>
      replaceKey
        ? current.map((r) => (r.key === replaceKey ? queued[0] : r))
        : [...[...queued].reverse(), ...current],
    );
    // Only the first finished photo of a batch is selected: the rest must not pull the form away
    // from the photo the operator is already checking.
    batch.forEach((item, index) => {
      uploadQueue.current = uploadQueue.current.then(() => uploadOne(item, { select: index === 0 }));
    });
  }

  async function uploadOne({ key, file, deviceType: type, uploadBatch }, { select }) {
    updateRow(key, { status: 'uploading' });
    try {
      const image = await uploadImage({
        file,
        deviceType: type,
        orderNo,
        panelNo,
        uploadBatch,
        onSent: () => updateRow(key, { status: 'reading' }),
      });
      updateRow(key, { status: 'uploaded', image });
      refreshBatch(uploadBatch, key);
      if (select) selectUploaded(key);
      notifyPendingChanged();
      if (image.extraction?.status === 'failed') {
        setUnread((current) => [...current, `${file.name}: ${extractionErrorText(image.extraction.error)}`]);
      } else if (image.extraction?.error) {
        // The vision model failed but OCR filled some fields as suggestions.
        setUnread((current) => [
          ...current,
          `${file.name}: ${extractionErrorText(image.extraction.error)} — yalnızca OCR'nin okuduğu alanlar dolduruldu, doğrula`,
        ]);
      }
    } catch (err) {
      updateRow(key, { status: 'failed', error: errorText(err), retake: isQualityRejection(err) });
    }
  }

  function startRetake(key) {
    retakeKey.current = key;
    retakeInput.current.value = '';
    retakeInput.current.click();
  }

  // A photo always belongs to one device type; selecting it switches the form to that type.
  function selectPhoto(key, { keepResult = false } = {}) {
    const row = rows.find((r) => r.key === key);
    setSelectedKey(key);
    setFieldErrors({});
    setMoveConflict(null);
    if (!keepResult) setResult(null);
    if (row?.image) setDeviceType(row.image.deviceType);
  }

  function changeDeviceType(type) {
    setDeviceType(type);
    setFieldErrors({});
    if (selected && selected.image.deviceType !== type) setSelectedKey(null);
  }

  // The next photo still waiting for review, after the current one in list order (wrapping around).
  function nextPendingKey(currentRows, currentKey) {
    const pending = currentRows.filter((r) => r.status === 'uploaded' && r.image.status !== 'reviewed');
    const index = currentRows.findIndex((r) => r.key === currentKey);
    return (
      pending.find((r) => currentRows.indexOf(r) > index)?.key ??
      pending.find((r) => r.key !== currentKey)?.key ??
      null
    );
  }

  // Approve: one request; a 409 is answered by the operator and the same request is sent again
  // with confirmMove. Conflicting values are not an error: the rest was saved, the operator sees what was not.
  // deviceId adds the photo to that device of this panel instead of finding it by the ID No.
  async function approve(fields, { confirmMove = false, deviceId } = {}) {
    const row = selected;
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    setMoveConflict(null);
    setResult(null);
    try {
      const outcome = await commitDevice({
        imageId: row.image.id,
        deviceType: row.image.deviceType,
        fields,
        deviceId,
        confirmMove,
      });
      const image = await getImage(row.image.id);
      const nextRows = rows.map((r) => (r.key === row.key ? { ...r, image } : r));
      setRows(nextRows);
      setDrafts((current) => ({ ...current, [row.key]: undefined }));
      // The request is kept: "Yeniyi yaz" sends it again for one conflicting field.
      // A clean approval is a toast: nothing to decide. Conflicts stay on the page as a message bar
      // with the Kayıtlıyı tut / Yeniyi yaz buttons.
      if (outcome.conflicts.length === 0) {
        const { title, detail } = commitSummary({ ...outcome, kept: [] });
        setResult(null);
        showToast({ type: 'success', title, message: detail });
      } else {
        setResult({
          ...outcome,
          request: { imageId: row.image.id, deviceType: row.image.deviceType, fields, deviceId },
          kept: [],
        });
        // The conflict question is at the top of the page; bring it into view after it renders.
        requestAnimationFrame(() => document.querySelector('.commit-result')?.scrollIntoView({ block: 'nearest' }));
      }
      notifyPendingChanged();
      refreshDevices();
      const next = nextPendingKey(nextRows, row.key);
      if (next) selectPhoto(next, { keepResult: true });
    } catch (err) {
      if (err.code === 'DEVICE_EXISTS_IN_ANOTHER_PANEL') {
        setMoveConflict({ fields, existing: err.body.existingDevice });
      } else if (fieldErrorText(err)) {
        setFieldErrors({ [err.body.field]: fieldErrorText(err) });
      } else {
        setError(`Kaydedilemedi: ${errorText(err)}`);
      }
      // Adding to a device is started from the devices table, far from the form and the page top:
      // the reason is also shown where the operator is looking.
      if (deviceId) {
        showToast({ type: 'error', title: 'Fotoğraf cihaza eklenemedi', message: fieldErrorText(err) ?? errorText(err) });
      }
    } finally {
      setSubmitting(false);
    }
  }

  // A conflicting value was not written. "Kayıtlıyı tut" needs no request (that is the default);
  // "Yeniyi yaz" sends the same approval again with that field resolved as incoming.
  function keepConflict(key) {
    setResult((current) => ({
      ...current,
      kept: [...current.kept, key],
      conflicts: current.conflicts.filter((c) => c.key !== key),
    }));
  }

  async function overwriteConflict(key) {
    setResolvingKey(key);
    setError(null);
    try {
      const outcome = await commitDevice({
        ...result.request,
        resolveConflicts: { [key]: 'incoming' },
      });
      setResult((current) => ({
        ...current,
        device: outcome.device,
        overwritten: [...current.overwritten, ...outcome.overwritten],
        conflicts: current.conflicts.filter((c) => c.key !== key),
      }));
      refreshDevices();
    } catch (err) {
      setError(`Yeni değer yazılamadı: ${errorText(err)}`);
    } finally {
      setResolvingKey(null);
    }
  }

  function skip() {
    setResult(null);
    setMoveConflict(null);
    const next = nextPendingKey(rows, selectedKey);
    if (next) selectPhoto(next);
    else setSelectedKey(null);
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

  const crumbs = [
    { label: 'Siparişler', to: '/orders' },
    { label: `Sipariş ${orderNo}`, to: orderPath(orderNo) },
    { label: `Pano ${panelNo}` },
  ];

  if (notFound) {
    return (
      <IxContent>
        <div slot="header">
          <PageBreadcrumb items={crumbs} />
          <IxContentHeader
            hasBackButton
            onBackButtonClick={() => navigate(orderPath(orderNo))}
            headerSubtitle={`Sipariş ${orderNo}`}
            headerTitle={`Pano ${panelNo}`}
          />
        </div>
        <IxEmptyState
          icon={iconSearch}
          header="Pano bulunamadı"
          description={`${notFound}. Fotoğraf yalnızca kayıtlı bir panoya yüklenir: siparişi "Yeni sipariş" ile, panoyu sipariş sayfasından ekle.`}
        />
      </IxContent>
    );
  }

  return (
    <IxContent>
      <div slot="header">
        <PageBreadcrumb items={crumbs} />
        <IxContentHeader
          hasBackButton
          onBackButtonClick={() => navigate(orderPath(orderNo))}
          headerSubtitle={[`Sipariş ${orderNo}`, panel?.order.customer].filter(Boolean).join(' · ')}
          headerTitle={`Pano ${panelNo}`}
        />
      </div>

      <DevicesPanel
        devices={devices}
        deviceTypes={deviceTypes}
        assignPhoto={
          selected && selected.image.status !== 'reviewed'
            ? { name: selected.image.original.name, deviceType: selected.image.deviceType }
            : null
        }
        assigning={submitting}
        onAssign={(device) => assignTo(device.id)}
      />

      {fromPending && (
        <IxMessageBar type="information" className="page-message" onClosedChange={() => setFromPending(false)}>
          <div className="message-body">
            <span>
              Onay bekleyenler listesinden geldin. Seçtiğin fotoğraf açıldı:{' '}
              <strong>{selected?.image.original.name ?? '…'}</strong>
            </span>
            <IxButton variant="tertiary" onClick={() => navigate('/pending')}>
              Listeye dön
            </IxButton>
          </div>
        </IxMessageBar>
      )}

      {error && (
        <IxMessageBar type="danger" className="page-message" onClosedChange={() => setError(null)}>
          {error}
        </IxMessageBar>
      )}

      {moveConflict && (
        <IxMessageBar type="warning" className="page-message" persistent>
          <div className="message-body">
            {/* Worded without Turkish case suffixes on numbers ("Pano 6'ya", "Pano 9'a" vary by number). */}
            <span>
              Bu {fieldLabel(typeDefinition?.mergeKey)} başka bir panoda kayıtlı:{' '}
              <strong>
                {moveConflict.existing.orderNo !== orderNo && `Sipariş ${moveConflict.existing.orderNo} · `}
                Pano {moveConflict.existing.panelNo}
              </strong>
              . Yanlış pano mu seçtiniz, yoksa cihaz taşındı mı?
            </span>
            <span className="message-actions">
              <IxButton
                variant="secondary"
                loading={submitting}
                onClick={() => approve(moveConflict.fields, { confirmMove: true })}
              >
                Bu panoya taşı (Pano {panelNo})
              </IxButton>
              <IxButton variant="tertiary" onClick={() => setMoveConflict(null)}>
                Vazgeç
              </IxButton>
            </span>
          </div>
        </IxMessageBar>
      )}

      {result && (
        <CommitResult
          result={result}
          resolvingKey={resolvingKey}
          onKeep={keepConflict}
          onOverwrite={overwriteConflict}
          onClose={() => setResult(null)}
        />
      )}

      {unread.length > 0 && (
        <IxMessageBar type="warning" className="page-message" onClosedChange={() => setUnread([])}>
          <div>Otomatik okuma yapılamadı; fotoğraf kaydedildi, değerleri elle gir.</div>
          <ul className="conflicts">
            {unread.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </IxMessageBar>
      )}

      {mismatches.length > 0 && (
        <LabelMismatch
          mismatches={mismatches}
          onOpenRead={() => {
            const read = Object.fromEntries(mismatches.map((m) => [m.key, m.read]));
            navigate(panelPath({ orderNo: read.orderNo ?? orderNo, panelNo: read.panelNo ?? panelNo }));
          }}
          onKeepSelected={() => setDismissedMismatches((current) => new Set(current).add(selected.image.id))}
        />
      )}

      <div className="workspace">
        <section className="workspace-column">
          <StepHeader
            step={1}
            title="Fotoğraf yükle"
            description="Kesicinin ön, arka ve yan yüzünü birlikte seçebilirsin."
          />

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
            disabled={deviceTypes.length === 0 || loading}
            // Stays open while the queue runs: more files dropped meanwhile join the end of it.
            state="SELECT_FILE"
            selectFileText="Fotoğrafı buraya sürükle · JPG, JPEG veya PNG · birden fazla seçilebilir"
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

          {loading ? (
            <IxSpinner size="sm" />
          ) : rows.length > 0 ? (
            <>
              <PhotoViewer
                key={selected?.key ?? 'none'}
                src={selected?.image.file.url}
                alt={selected ? `Seçili fotoğraf: ${selected.image.original.name}` : ''}
              />

              <IxTypography format="h5">
                Bu panoda yüklenenler · {uploadedCount} fotoğraf
                {awaitingCount > 0 && ` · ${awaitingCount} onay bekliyor`}
              </IxTypography>
              <PhotoList
                rows={rows}
                selectedKey={selectedKey}
                onSelect={selectPhoto}
                onRetake={startRetake}
                onRemove={removeRow}
              />
            </>
          ) : (
            // No photo yet: one instruction instead of an empty preview and an empty list.
            <IxEmptyState
              className="empty-state"
              icon={iconImage}
              header="Başlamak için kesicinin fotoğraflarını yükle."
              description="Fotoğrafları yukarıdaki kutuya sürükle ya da “Dosya seç”e bas. Ön, arka ve yan yüz birlikte seçilebilir."
            />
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
              fieldErrors={fieldErrors}
              submitting={submitting}
              onSubmit={approve}
              onSkip={skip}
              devices={devices.filter((d) => d.deviceType === typeDefinition.key)}
              batchSize={selected?.uploadBatch ? rows.filter((r) => r.uploadBatch === selected.uploadBatch).length : 0}
              onAssign={assignTo}
              collectRef={collectFields}
            />
          )}
        </section>
      </div>

    </IxContent>
  );
}

// The order/panel number read from a panel label differs from the panel the photo was uploaded to.
// Never corrected silently: the operator says which one is right.
function LabelMismatch({ mismatches, onOpenRead, onKeepSelected }) {
  return (
    <IxMessageBar type="warning" className="page-message" persistent>
      <div className="message-body">
        <span>
          Etiketten okunan değer seçili panoyla uyuşmuyor:{' '}
          {mismatches.map((m, i) => (
            <span key={m.key}>
              {i > 0 && ', '}
              {fieldLabel(m.key)} etikette <code>{m.read}</code>, seçili <code>{m.selected}</code>
            </span>
          ))}
          . Hangisi doğru? Fotoğraf seçili panoya kaydedildi; etiket doğruysa fotoğrafı o panoya yükle.
        </span>
        <span className="message-actions">
          <IxButton variant="secondary" onClick={onOpenRead}>
            Etiketteki panoyu aç
          </IxButton>
          <IxButton variant="tertiary" onClick={onKeepSelected}>
            Seçili pano doğru
          </IxButton>
        </span>
      </div>
    </IxMessageBar>
  );
}

// "Yeni cihaz kaydedildi: OE/…" and what was written, kept or overwritten.
function commitSummary({ device, created, moved, filled, overwritten, kept }) {
  const labels = (keys) => keys.map((key) => fieldLabel(key)).join(', ');
  const title = `${created ? 'Yeni cihaz kaydedildi' : moved ? 'Cihaz bu panoya taşındı' : 'Mevcut cihaza eklendi'}: ${device.mergeKey}`;
  const detail = [
    filled.length ? `yazılan: ${labels(filled)}` : 'yeni değer yok',
    overwritten.length > 0 && `yenisi yazılan: ${labels(overwritten)}`,
    kept.length > 0 && `kayıtlısı tutulan: ${labels(kept)}`,
  ]
    .filter(Boolean)
    .join(' · ');
  return { title, detail };
}

// What the approval did: values written to the device, and values that disagree with what the
// device already had. Conflicts were not written; the operator keeps the recorded value or writes
// the new one, field by field.
function CommitResult({ result, resolvingKey, onKeep, onOverwrite, onClose }) {
  const { conflicts } = result;
  const { title, detail } = commitSummary(result);
  return (
    <IxMessageBar
      type={conflicts.length ? 'warning' : 'success'}
      className="page-message commit-result"
      onClosedChange={onClose}
    >
      <div>
        {title} · {detail}
      </div>
      {conflicts.length > 0 && (
        <div className="conflicts">
          Kayıtlı değerle çelişen alanlar yazılmadı. Hangisi doğru?
          <ul>
            {conflicts.map((c) => (
              <li key={c.key} className="conflict-row">
                <span>
                  {fieldLabel(c.key)}: kayıtlı <code>{c.existing}</code>, girilen <code>{c.incoming}</code>
                </span>
                <span className="message-actions">
                  <IxButton variant="tertiary" disabled={resolvingKey !== null} onClick={() => onKeep(c.key)}>
                    Kayıtlıyı tut
                  </IxButton>
                  <IxButton
                    variant="secondary"
                    loading={resolvingKey === c.key}
                    disabled={resolvingKey !== null && resolvingKey !== c.key}
                    onClick={() => onOverwrite(c.key)}
                  >
                    Yeniyi yaz
                  </IxButton>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </IxMessageBar>
  );
}
