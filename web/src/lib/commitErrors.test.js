import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError } from '../api/client.js';
import { anotherPanelConflict, locksResubmit, moveHereLabel, movePhotoLabel } from './commitErrors.js';
import { dative, locativeKi } from './turkishSuffix.js';

// The 409 the server sends when the ID No is already a device of another panel (routes/devices.js).
const conflict409 = (existingDevice) =>
  new ApiError(409, 'DEVICE_EXISTS_IN_ANOTHER_PANEL', 'OE/260603600069 is already registered in panel 11.', {
    error: { code: 'DEVICE_EXISTS_IN_ANOTHER_PANEL', message: '…' },
    existingDevice,
  });

const breaker = { deviceType: 'circuit_breaker', mergeKey: 'idNo' };

describe('approving an ID No that belongs to another panel', () => {
  it('says why in plain words and where the device is', () => {
    const conflict = anotherPanelConflict(conflict409({ id: 42, panelId: 7, panelNo: '11', orderNo: '7024000001' }), breaker);
    assert.equal(
      conflict.message,
      "Bu ID No zaten Sipariş 7024000001 · Pano 11'deki bir cihaza ait. Bir kesici tek panoda bulunabilir.",
    );
    assert.equal(conflict.title, 'ID No başka bir panoda kayıtlı');
    assert.equal(conflict.fieldMessage, "Sipariş 7024000001 · Pano 11'deki bir cihaza ait");
    assert.deepEqual(conflict.existing, { id: 42, panelId: 7, panelNo: '11', orderNo: '7024000001' });
  });

  it('offers to open that panel, and to move the device into the current one', () => {
    const conflict = anotherPanelConflict(conflict409({ id: 1, panelId: 2, panelNo: '11', orderNo: '7024000001' }), breaker);
    assert.equal(conflict.goToLabel, "Pano 11'e git");
    assert.equal(moveHereLabel('3'), "Cihazı Pano 3'e taşı");
    assert.equal(moveHereLabel('6'), "Cihazı Pano 6'ya taşı");
  });

  it('names the device type and its merge key for transformers', () => {
    const ct = anotherPanelConflict(conflict409({ id: 1, panelId: 2, panelNo: '4', orderNo: '7024000001' }), {
      deviceType: 'current_transformer',
      mergeKey: 'serialNumber',
    });
    assert.equal(
      ct.message,
      "Bu seri numarası zaten Sipariş 7024000001 · Pano 4'teki bir cihaza ait. Bir akım trafosu tek panoda bulunabilir.",
    );
    assert.equal(ct.title, 'Seri numarası başka bir panoda kayıtlı');
  });

  it('words a panel name it cannot read aloud without a suffix', () => {
    const conflict = anotherPanelConflict(conflict409({ id: 1, panelId: 2, panelNo: '15.MA', orderNo: '7024000001' }), breaker);
    assert.equal(
      conflict.message,
      'Bu ID No zaten başka bir panodaki cihaza ait (Sipariş 7024000001 · Pano 15.MA). Bir kesici tek panoda bulunabilir.',
    );
    assert.equal(conflict.goToLabel, 'Kayıtlı panoyu aç (Pano 15.MA)');
  });

  it('is not a conflict for any other error', () => {
    assert.equal(anotherPanelConflict(new ApiError(409, 'IMAGE_ALREADY_REVIEWED', '…', {}), breaker), null);
    assert.equal(anotherPanelConflict(new ApiError(0, 'NETWORK_ERROR', '…'), breaker), null);
  });
});

describe('sending the same approval again', () => {
  it('is locked after a refusal, not after a network or server failure', () => {
    assert.equal(locksResubmit(conflict409({ panelNo: '11', orderNo: '7024000001' })), true);
    assert.equal(locksResubmit(new ApiError(400, 'INVALID_MERGE_KEY', '…')), true);
    assert.equal(locksResubmit(new ApiError(0, 'NETWORK_ERROR', '…')), false);
    assert.equal(locksResubmit(new ApiError(500, 'INTERNAL_ERROR', '…')), false);
  });
});

describe('Turkish suffixes after a number', () => {
  it('follow how the number is read aloud', () => {
    const cases = {
      1: ["1'e", "1'deki"],
      3: ["3'e", "3'teki"],
      4: ["4'e", "4'teki"],
      5: ["5'e", "5'teki"],
      6: ["6'ya", "6'daki"],
      9: ["9'a", "9'daki"],
      10: ["10'a", "10'daki"],
      11: ["11'e", "11'deki"],
      20: ["20'ye", "20'deki"],
      40: ["40'a", "40'taki"],
      60: ["60'a", "60'taki"],
      100: ["100'e", "100'deki"],
      2000: ["2000'e", "2000'deki"],
      0: ["0'a", "0'daki"],
    };
    for (const [n, [dat, loc]] of Object.entries(cases)) {
      assert.equal(dative(n), dat, n);
      assert.equal(locativeKi(n), loc, n);
    }
  });

  it('read a panel name by its trailing digits, and give up on one that ends in letters', () => {
    assert.equal(dative('Pano 15.MA001'), "Pano 15.MA001'e");
    assert.equal(dative('Pano FCB3A'), null);
    assert.equal(locativeKi('Pano FCB3A'), null);
  });
});

describe('moving a photo to the panel its label names', () => {
  it('names the panel, and the order when it is another one', () => {
    assert.equal(movePhotoLabel({ orderNo: '7024000001', panelNo: '10' }, '7024000001'), "Fotoğrafı Pano 10'a taşı");
    assert.equal(movePhotoLabel({ orderNo: '7024000002', panelNo: '3' }, '7024000001'), "Fotoğrafı Sipariş 7024000002 · Pano 3'e taşı");
    assert.equal(movePhotoLabel({ orderNo: '7024000001', panelNo: 'MA' }, '7024000001'), 'Fotoğrafı etiketteki panoya taşı (Pano MA)');
  });
});
