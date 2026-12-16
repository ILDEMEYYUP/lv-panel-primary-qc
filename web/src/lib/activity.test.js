import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { activityText, activityTime, orderCounts, orderProgress } from './activity.js';

const event = (type, extra = {}) => ({ type, panelNo: '1', orderNo: '7024068125', mergeKey: 'OE/261006500143', keys: [], ...extra });

describe('the start page activity', () => {
  it('says what happened and where', () => {
    assert.equal(activityText(event('device_created')), 'OE/261006500143 kaydedildi · Pano 1');
    assert.equal(activityText(event('device_completed', { panelNo: '2' })), 'OE/261006500143 tamamlandı · Pano 2');
    assert.equal(activityText(event('label_read')), 'Pano etiketi okundu · Pano 1');
    assert.equal(activityText(event('label_approved')), 'Pano etiketi onaylandı · Pano 1');
    assert.equal(
      activityText(event('device_edited', { keys: ['ratedCurrent'] })),
      'OE/261006500143 elle düzeltildi (In değeri) · Pano 1',
    );
  });

  it('shows the time, with the day when it was not today', () => {
    const now = new Date(2026, 11, 17, 9, 0);
    assert.equal(activityTime(new Date(2026, 11, 17, 0, 29).toISOString(), now), '00:29');
    assert.equal(activityTime(new Date(2026, 11, 16, 22, 24).toISOString(), now), 'dün 22:24');
    assert.equal(activityTime(new Date(2026, 11, 14, 9, 5).toISOString(), now), '14.12 09:05');
  });
});

describe('order progress', () => {
  it('is the share of completed panels', () => {
    assert.equal(orderProgress({ panelCount: 4, completedPanelCount: 2 }), 50);
    assert.equal(orderProgress({ panelCount: 3, completedPanelCount: 2 }), 67);
    assert.equal(orderProgress({ panelCount: 0, completedPanelCount: 0 }), 0);
  });

  it('counts panels, devices and what is missing', () => {
    assert.equal(orderCounts({ panelCount: 4, deviceCount: 2, incompleteDeviceCount: 1, pendingCount: 0 }), '4 pano · 2 cihaz · 1 eksik');
    assert.equal(orderCounts({ panelCount: 4, deviceCount: 2, incompleteDeviceCount: 0, pendingCount: 3 }), '4 pano · 2 cihaz · 3 onay bekliyor');
  });
});
