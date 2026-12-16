import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findGroup, groupApproval, mergeGroupFields } from './deviceGroup.js';

// The circuit breaker definition as GET /api/device-types returns it (only what the group logic reads).
const breaker = {
  key: 'circuit_breaker',
  mergeKey: 'idNo',
  fields: [
    { key: 'yellowLabel' },
    { key: 'tag' },
    { key: 'designation' },
    { key: 'idNo', pattern: '^OE/\\d{12}$' },
    { key: 'ratedCurrent' },
    { key: 'productCode' },
    { key: 'productOptions' },
  ],
};

let seq = 0;
// A workspace row for an uploaded photo; fields: { key: value | [value, score] | { value, score, inferred } }.
function photo(fields, { batch = 'b1', status = 'extracted', deviceType = 'circuit_breaker', rowStatus = 'uploaded' } = {}) {
  seq += 1;
  const id = `img-${seq}`;
  return {
    key: id,
    status: rowStatus,
    uploadBatch: batch,
    image: {
      id,
      deviceType,
      status,
      createdAt: `2026-12-15T10:00:${String(seq).padStart(2, '0')}.000Z`,
      fields: breaker.fields.map(({ key }) => {
        const given = fields[key];
        const value = Array.isArray(given) ? given[0] : typeof given === 'object' && given ? given.value : (given ?? null);
        const score = Array.isArray(given) ? given[1] : typeof given === 'object' && given ? given.score : value ? 90 : 0;
        return { key, value, score, note: null, inferred: !!given?.inferred };
      }),
    },
  };
}

// The acceptance case: yellow label on the front, ID No on the plate, MLFB on the side.
function threeSides() {
  const front = photo({ yellowLabel: '-QA1 -LBB01', tag: 'QA1', designation: 'LBB01', ratedCurrent: '5000A',
    idNo: { value: 'OE/260603600069', score: 30, inferred: true } });
  const back = photo({ idNo: ['OE/260603600069', 100] });
  const side = photo({ productCode: ['3WA1350-5FE61-1AA4', 95], productOptions: 'Z B40 D80 F40 R30',
    idNo: { value: 'OE/260603600069', score: 30, inferred: true } });
  // The grid shows the newest photo first.
  return { front, back, side, rows: [side, back, front] };
}

describe('finding the group of the selected photo', () => {
  it('groups the pending photos of one upload batch, in upload order', () => {
    const { front, back, side, rows } = threeSides();
    const group = findGroup(rows, back.key, breaker);
    assert.deepEqual(group.members.map((m) => [m.row.key, m.label]), [
      [front.key, '1/3'],
      [back.key, '2/3'],
      [side.key, '3/3'],
    ]);
    assert.equal(group.key, 'group:b1');
  });

  it('works photo by photo for a single photo, or a batch with one photo left to review', () => {
    const single = photo({ idNo: 'OE/260603600069' }, { batch: 'b2' });
    assert.equal(findGroup([single], single.key, breaker), null);
    const { front, back, side } = threeSides();
    const reviewed = (row) => ({ ...row, image: { ...row.image, status: 'reviewed' } });
    assert.equal(findGroup([reviewed(front), reviewed(back), side], side.key, breaker), null);
    // Two photos still pending are still a group; a reviewed photo is not part of it.
    assert.equal(findGroup([reviewed(front), back, side], side.key, breaker).members.length, 2);
    assert.equal(findGroup([reviewed(front), back, side], front.key, breaker), null);
  });

  it('forms no group when the photos read two different ID Nos', () => {
    const a = photo({ idNo: 'OE/260603600069' }, { batch: 'b3' });
    const b = photo({ idNo: 'OE/260603600070' }, { batch: 'b3' });
    assert.equal(findGroup([a, b], a.key, breaker), null);
    // A partial read is not a second ID No.
    const c = photo({ idNo: 'OE/2606' }, { batch: 'b4' });
    const d = photo({ idNo: 'OE/260603600069' }, { batch: 'b4' });
    assert.ok(findGroup([c, d], c.key, breaker));
  });

  it('waits until every photo of the batch has been read, and leaves out failed uploads and other types', () => {
    const { front, back, side } = threeSides();
    const reading = { ...side, status: 'reading' };
    assert.equal(findGroup([reading, back, front], back.key, breaker), null);
    const failed = { key: 'failed-1', status: 'failed', uploadBatch: 'b1' };
    assert.equal(findGroup([failed, side, back, front], back.key, breaker).members.length, 3);
    const ct = photo({}, { deviceType: 'current_transformer' });
    assert.equal(findGroup([ct, side, back, front], back.key, breaker).members.length, 3);
  });
});

describe('panel label photos', () => {
  it('are never grouped: a label is approved on its own, not as a device', () => {
    const label = { key: 'panel_label', mergeKey: null, fields: [{ key: 'orderNo' }, { key: 'panelNo' }] };
    const rows = [photo({}, { deviceType: 'panel_label' }), photo({}, { deviceType: 'panel_label' })];
    assert.equal(findGroup(rows, rows[0].key, label), null);
  });
});

describe('merging the fields of a group', () => {
  const byKey = (merged) => Object.fromEntries(merged.map((m) => [m.key, m]));

  it('takes each value from the photo that read it', () => {
    const { front, back, side, rows } = threeSides();
    const fields = byKey(mergeGroupFields(findGroup(rows, front.key, breaker), breaker));
    assert.equal(fields.yellowLabel.value, '-QA1 -LBB01');
    assert.equal(fields.yellowLabel.source.row.key, front.key);
    assert.equal(fields.productCode.source.row.key, side.key);
    assert.equal(fields.productCode.score, 95);
    // The batch copied the ID No to the front and the side as a suggestion; the plate is where it was read.
    assert.equal(fields.idNo.value, 'OE/260603600069');
    assert.equal(fields.idNo.source.row.key, back.key);
    assert.equal(fields.idNo.score, 100);
    assert.equal(fields.idNo.inferred, false);
  });

  it('leaves a field no photo shows empty, as missing', () => {
    const { rows, front } = threeSides();
    const fields = byKey(mergeGroupFields(findGroup(rows, front.key, breaker), breaker));
    for (const key of ['yellowLabel', 'idNo', 'productCode']) assert.equal(fields[key].missing, false);
    const blank = photo({ idNo: 'OE/260603600069' }, { batch: 'b5' });
    const other = photo({ ratedCurrent: '1000A' }, { batch: 'b5' });
    const merged = byKey(mergeGroupFields(findGroup([blank, other], blank.key, breaker), breaker));
    assert.deepEqual([merged.productCode.missing, merged.productCode.value, merged.productCode.source], [true, null, null]);
  });

  it('shows two different readings as a conflict and does not choose between them', () => {
    const a = photo({ idNo: 'OE/260603600069', ratedCurrent: ['5000A', 70] }, { batch: 'b6' });
    const b = photo({ ratedCurrent: ['500A', 95] }, { batch: 'b6' });
    const c = photo({ ratedCurrent: ['5000A', 85] }, { batch: 'b6' });
    const { ratedCurrent } = byKey(mergeGroupFields(findGroup([a, b, c], a.key, breaker), breaker));
    assert.equal(ratedCurrent.conflict, true);
    assert.equal(ratedCurrent.value, null);
    assert.deepEqual(
      ratedCurrent.options.map((o) => [o.value, o.score, o.source.label, o.sources.map((s) => s.label)]),
      [
        ['5000A', 85, '3/3', ['1/3', '3/3']],
        ['500A', 95, '2/3', ['2/3']],
      ],
    );
  });
});

describe('approving a group', () => {
  it('sends every value with the photo it came from', () => {
    const { front, back, side, rows } = threeSides();
    const merged = mergeGroupFields(findGroup(rows, front.key, breaker), breaker);
    const { fields, sources, unresolved } = groupApproval(merged, {});
    assert.deepEqual(unresolved, []);
    assert.equal(fields.idNo, 'OE/260603600069');
    assert.equal(fields.productOptions, 'Z B40 D80 F40 R30');
    assert.deepEqual(sources, {
      yellowLabel: front.image.id,
      tag: front.image.id,
      designation: front.image.id,
      idNo: back.image.id,
      ratedCurrent: front.image.id,
      productCode: side.image.id,
      productOptions: side.image.id,
    });
  });

  it('waits for the operator to settle a conflict, and credits the chosen photo', () => {
    const a = photo({ idNo: 'OE/260603600069', ratedCurrent: '5000A' }, { batch: 'b7' });
    const b = photo({ ratedCurrent: '500A' }, { batch: 'b7' });
    const merged = mergeGroupFields(findGroup([a, b], a.key, breaker), breaker);
    assert.deepEqual(groupApproval(merged, {}).unresolved, ['ratedCurrent']);
    const chosen = groupApproval(merged, { ratedCurrent: '500A' });
    assert.deepEqual([chosen.unresolved, chosen.fields.ratedCurrent, chosen.sources.ratedCurrent], [[], '500A', b.image.id]);
    // A value typed by hand settles it too; no photo read it, so it names no source.
    const typed = groupApproval(merged, { ratedCurrent: '1600A' });
    assert.deepEqual([typed.unresolved, typed.sources.ratedCurrent], [[], undefined]);
  });
});
