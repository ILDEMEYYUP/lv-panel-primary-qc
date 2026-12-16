// Photos chosen together (one uploadBatch) are usually one device seen from several sides: the yellow label on
// the front, the ID No on the plate, the MLFB on the side. This turns such a batch into one set of fields, each
// value with the photo it came from, so the device is checked and approved once instead of photo by photo.

// The group the selected photo belongs to, or null when the screen should work photo by photo:
//  - a group is the photos of the selected photo's batch that are uploaded, read, still pending and of its type,
//  - there must be at least two of them, and none of the batch may still be sending or reading,
//  - photos that read different valid merge keys (two ID Nos) are two devices: no group,
//  - a type that is not a device (the panel label) is approved photo by photo.
// Members are in upload order, which gives each its "1/3" number.
//   { key, uploadBatch, members: [{ row, index, label }] }
export function findGroup(rows, selectedKey, typeDefinition) {
  if (!typeDefinition?.mergeKey) return null;
  const selected = rows.find((r) => r.key === selectedKey);
  const batch = selected?.uploadBatch;
  if (!batch || selected.status !== 'uploaded' || selected.image.status === 'reviewed') return null;
  const inBatch = rows.filter((r) => r.uploadBatch === batch);
  if (inBatch.some((r) => ['queued', 'uploading', 'reading'].includes(r.status))) return null;

  const pending = inBatch
    .filter((r) => r.status === 'uploaded' && r.image.status !== 'reviewed')
    .filter((r) => r.image.deviceType === selected.image.deviceType)
    .sort((a, b) => a.image.createdAt.localeCompare(b.image.createdAt) || a.key.localeCompare(b.key));
  if (pending.length < 2) return null;
  if (readMergeKeys(pending, typeDefinition).size > 1) return null;

  return {
    key: `group:${batch}`,
    uploadBatch: batch,
    members: pending.map((row, i) => ({ row, index: i, label: `${i + 1}/${pending.length}` })),
  };
}

// The valid merge keys the photos read themselves (a value suggested from the batch is not a reading).
function readMergeKeys(rows, typeDefinition) {
  const keyField = typeDefinition?.fields.find((f) => f.key === typeDefinition.mergeKey);
  if (!keyField) return new Set();
  const valid = (value) => !keyField.pattern || new RegExp(keyField.pattern).test(value);
  const values = rows
    .map((r) => r.image.fields.find((f) => f.key === keyField.key))
    .filter((f) => f?.value != null && !f.inferred && valid(f.value))
    .map((f) => f.value);
  return new Set(values);
}

// One entry per field of the type, in definition order:
//   { key, value, score, note, source, sources, options, conflict, missing }
// source: the member the value is shown from (the best-scored photo that read it); sources: every member that
// read that same value. When the photos read different values, conflict is true, value is null and options
// lists each value once with its best-scored photo: the operator chooses, the screen never does.
// A value suggested from the batch (inferred) counts only when no photo read the field itself.
export function mergeGroupFields(group, typeDefinition) {
  return typeDefinition.fields.map(({ key }) => {
    const readings = group.members
      .map((member) => ({ member, field: member.row.image.fields.find((f) => f.key === key) }))
      .filter(({ field }) => field?.value != null);
    const own = readings.filter(({ field }) => !field.inferred);
    const used = own.length > 0 ? own : readings;

    const options = distinctValues(used);
    if (options.length === 0) {
      return { key, value: null, score: null, note: null, source: null, sources: [], options: [], conflict: false, missing: true };
    }
    if (options.length > 1) {
      return { key, value: null, score: null, note: null, source: null, sources: [], options, conflict: true, missing: false };
    }
    const [only] = options;
    return { ...only, key, options, conflict: false, missing: false };
  });
}

// Each distinct value once, from the photo that read it with the best score; ties go to the earlier photo.
function distinctValues(readings) {
  const byValue = new Map();
  for (const { member, field } of readings) {
    const entry = byValue.get(field.value) ?? { value: field.value, sources: [] };
    entry.sources.push(member);
    if (!entry.best || (field.score ?? -1) > (entry.best.score ?? -1)) {
      entry.source = member;
      entry.best = field;
    }
    byValue.set(field.value, entry);
  }
  return [...byValue.values()].map(({ value, source, sources, best }) => ({
    value,
    score: best.score,
    note: best.note,
    inferred: !!best.inferred,
    source,
    sources,
  }));
}

// The values and their sources to approve. edits: the operator's values by key (typed or an option chosen).
// A value is credited to the photo that read it; a typed value that no photo read names no source (the server
// credits it to the first photo). Returns { fields, sources, unresolved } — unresolved: keys still in conflict.
export function groupApproval(merged, edits) {
  const fields = {};
  const sources = {};
  const unresolved = [];
  for (const entry of merged) {
    const edited = edits[entry.key];
    const value = edited !== undefined ? edited : entry.value;
    if (entry.conflict && edited === undefined) unresolved.push(entry.key);
    fields[entry.key] = value ?? '';
    const from = entry.options.find((o) => o.value === value)?.source;
    if (from) sources[entry.key] = from.row.image.id;
  }
  return { fields, sources, unresolved };
}
