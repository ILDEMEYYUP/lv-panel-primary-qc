import { deviceTypeLabel } from './labels.js';
import { dative, locativeKi } from './turkishSuffix.js';

// The merge key as it reads inside a sentence ("Bu ID No …", "Bu seri numarası …").
const KEY_NAMES = { idNo: 'ID No', serialNumber: 'seri numarası' };

// An approval refused with 409 DEVICE_EXISTS_IN_ANOTHER_PANEL: the merge key belongs to a device of another
// panel. Says why in plain words and where that device is; null for any other error.
//   { existing, title, message, fieldMessage, goToLabel }
// existing is the server's { id, panelId, panelNo, orderNo }; goToLabel names the button that opens that panel.
export function anotherPanelConflict(err, { deviceType, mergeKey }) {
  const existing = err?.code === 'DEVICE_EXISTS_IN_ANOTHER_PANEL' ? err.body?.existingDevice : null;
  if (!existing) return null;
  const key = KEY_NAMES[mergeKey] ?? 'numara';
  const device = deviceTypeLabel(deviceType).toLocaleLowerCase('tr');
  const panel = `Pano ${existing.panelNo}`;
  const place = `Sipariş ${existing.orderNo} · ${panel}`;
  // "Sipariş 7024000001 · Pano 11'deki"; a panel name with no reading gets a sentence without the suffix.
  const placeKi = locativeKi(place);
  const owner = placeKi ? `zaten ${placeKi} bir cihaza ait` : `zaten başka bir panodaki cihaza ait (${place})`;
  return {
    existing,
    title: `${key.charAt(0).toLocaleUpperCase('tr')}${key.slice(1)} başka bir panoda kayıtlı`,
    message: `Bu ${key} ${owner}. Bir ${device} tek panoda bulunabilir.`,
    fieldMessage: placeKi ? `${placeKi} bir cihaza ait` : `Başka panoda kayıtlı: ${place}`,
    goToLabel: dative(panel) ? `${dative(panel)} git` : `Kayıtlı panoyu aç (${panel})`,
  };
}

// The button that moves the device into the panel being worked on: "Cihazı Pano 3'e taşı".
export function moveHereLabel(panelNo) {
  const panel = dative(`Pano ${panelNo}`);
  return panel ? `Cihazı ${panel} taşı` : 'Cihazı bu panoya taşı';
}

// The button that moves a photo to the panel its label names: "Fotoğrafı Pano 10'a taşı", with the order
// when the label names another one.
export function movePhotoLabel({ orderNo, panelNo }, currentOrderNo) {
  const place = orderNo === currentOrderNo ? `Pano ${panelNo}` : `Sipariş ${orderNo} · Pano ${panelNo}`;
  return dative(place) ? `Fotoğrafı ${dative(place)} taşı` : `Fotoğrafı etiketteki panoya taşı (${place})`;
}

// A refusal (4xx) is the server's answer to these exact values: sending them again gets the same answer.
// A network or server error (status 0 or 5xx) may pass on a retry, so it does not lock the approve button.
export function locksResubmit(err) {
  return err?.status >= 400 && err.status < 500;
}
