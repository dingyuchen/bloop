import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeDive, sortKey } from './row.ts';

test('corrupt rows do not prevent reading nearby dives', () => {
  const dive = {
    id: '1',
    transcript: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    fields: { maxDepth: { value: 92, unit: 'feet' } },
  };
  const rows = [
    'bad',
    JSON.stringify({ ...dive, fields: { siteName: {} } }),
    JSON.stringify(dive),
    JSON.stringify({ ...dive, fields: { marineLife: [null] } }),
  ];
  assert.deepEqual(rows.map(row=>decodeDive(row)), [null, {...dive,fields:{}}, dive, {...dive,fields:{}}]);
});

test('sort keys use local creation day unless the diver supplied a date', () => {
  const previous = process.env.TZ;
  try {
    for (const [zone, hour, expected] of [
      ['America/Los_Angeles', '01', '2026-01-31'],
      ['Asia/Singapore', '20', '2026-02-02'],
    ]) {
      process.env.TZ = zone;
      const createdAt = '2026-02-01T' + hour + ':00:00Z';
      assert.equal(sortKey({ createdAt, fields: { startTime: '12:45' } }), expected + 'T12:45');
      assert.equal(sortKey({ createdAt, fields: { date: '2025-12-31' } }), '2025-12-31T00:00');
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test('damaged values leave the transcript and valid fields intact',()=>{
  const data=JSON.stringify({id:'1',createdAt:'not-a-date',transcript:'raw',fields:{
    date:'2026-02-30',startTime:'25:10',maxDepth:{value:20,unit:'fathoms'},
    buddies:['Alice',null],notes:'good',siteName:42,durationMinutes:'40'
  }});
  const dive=decodeDive(data)!;
  assert.deepEqual(dive.fields,{buddies:['Alice'],notes:'good'});
  assert.equal(dive.transcript,'raw');
  assert.equal(sortKey(dive),'T00:00');
  assert.equal(decodeDive(data,'2026-01-01')?.createdAt,'2026-01-01');
});
