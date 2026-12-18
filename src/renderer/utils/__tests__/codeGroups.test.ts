import fs from 'fs';
import path from 'path';
import useTcpStore from '../../useTcpStore';
import { loadMockScan, mockScenarioByName } from '../mockScanData';
import {
  DEFAULT_MARKER_PATTERN,
  DEFAULT_PLACE_CODE,
  groupScannedCodes,
  groupSyncRows,
  mergeCodeGroups,
  mergeSyncCodes,
  setMarkerPattern,
  setPalletPattern,
  setPlaceCode,
} from '../codeGroups';
import type { CodeEntry } from '../codeGroups';

const code = (
  content: string,
  source: string,
  x: number,
  y = 1000,
): CodeEntry => ({ content, source, center: { x, y }, added: false });

// Feeds photos (packets) in order, as the store does.
const scanOf = (...photos: CodeEntry[][]): CodeEntry[] =>
  photos.reduce((scan, photo) => mergeSyncCodes(scan, photo), [] as CodeEntry[]);

// The SYNC packet from the camera example.
const syncPacket = [
  code('SYNC-3', '3', 403, 1039),
  code('SYNC-2', '1', 403, 1039),
  code('SYNC-1', '1', 4820, 1118),
];
const codesPacket = [
  code('A1-04-01-C', '1', 4800, 2102),
  code('A1-04-00-C', '1', 4773, 2585),
];

// The two photos from the camera example, one column each. They read the
// same pallet codes.
const photoA104 = [
  code('A1-04-01-C', '1', 4800, 2102),
  code('A1-04-00-C', '1', 4773, 2585),
  code('1234567321', '1', 403, 1039),
  code('1255555521', '1', 4903, 1039),
  code('123454654321', '3', 22, 1118),
  code('12345465431121', '2', 22, 1118),
];
const photoA105 = [
  code('A1-05-01-C', '1', 4800, 2102),
  code('A1-05-00-C', '1', 4773, 2585),
  code('1234567321', '1', 403, 1039),
  code('1255555521', '1', 4903, 1039),
  code('123454654321', '3', 22, 1118),
  code('12345465431121', '2', 22, 1118),
];

const columnA104 = [
  { position: 'A1-04-00-C', codes: ['1255555521'] },
  { position: 'A1-04-02-C', codes: ['1234567321', '12345465431121'] },
  { position: 'A1-04-03-C', codes: ['123454654321'] },
];

describe('sync row grouping', () => {
  it('names the rows by counting from the photo place code', () => {
    const scan = scanOf(syncPacket, [
      ...codesPacket,
      code('PAL-0', '1', 4850), // before SYNC-1
      code('PAL-1', '1', 4700), // between SYNC-1 and SYNC-2
      code('PAL-3', '3', 100), // past SYNC-3
    ]);
    expect(groupSyncRows(scan)).toEqual({
      positions: [
        { position: 'A1-04-00-C', codes: ['PAL-0'] },
        { position: 'A1-04-01-C', codes: ['PAL-1'] },
        { position: 'A1-04-03-C', codes: ['PAL-3'] },
      ],
      unassigned: [],
    });
  });

  it('makes each photo its own column, named by its place code', () => {
    const scan = scanOf(syncPacket, photoA104, [
      code('A1-05-01-C', '1', 4800, 2102),
      code('A1-05-00-C', '1', 4773, 2585),
      code('2234567321', '1', 403, 1039),
      code('2255555521', '1', 4903, 1039),
      code('223454654321', '3', 22, 1118),
      code('22345465431121', '2', 22, 1118),
    ]);
    expect(groupSyncRows(scan)).toEqual({
      positions: [
        ...columnA104,
        { position: 'A1-05-00-C', codes: ['2255555521'] },
        { position: 'A1-05-02-C', codes: ['2234567321', '22345465431121'] },
        { position: 'A1-05-03-C', codes: ['223454654321'] },
      ],
      unassigned: [],
    });
  });

  it('keeps a code read in two photos in the first photo column', () => {
    const scan = scanOf(syncPacket, photoA104, photoA105);
    expect(groupSyncRows(scan)).toEqual({
      positions: columnA104,
      unassigned: [],
    });
  });

  it('takes the column from a later photo when the first had no place code', () => {
    const scan = scanOf(
      syncPacket,
      [code('PAL-1', '1', 4700)],
      [code('A1-06-01-C', '1', 4800), code('PAL-1', '1', 4700)],
    );
    expect(groupSyncRows(scan).positions).toEqual([
      { position: 'A1-06-01-C', codes: ['PAL-1'] },
    ]);
  });

  it('runs row 2 from SYNC-2 on source 1, through source 2, to SYNC-3 on source 3', () => {
    const scan = mergeSyncCodes(syncPacket, [
      code('SRC1-PAST-SYNC2', '1', 200),
      code('SRC2', '2', 4000),
      code('SRC3-BEFORE-SYNC3', '3', 2000),
    ]);
    expect(groupSyncRows(scan)).toEqual({
      positions: [
        {
          position: '2',
          codes: ['SRC1-PAST-SYNC2', 'SRC2', 'SRC3-BEFORE-SYNC3'],
        },
      ],
      unassigned: [],
    });
  });

  it('puts codes before SYNC-1 in row 0 and codes past the last SYNC in its row', () => {
    const scan = mergeSyncCodes(syncPacket, [
      code('SRC3-PAST-SYNC3', '3', 100),
      code('SRC1-BEFORE-SYNC1', '1', 4900),
      { content: 'NO-CENTER', source: '2', added: false },
    ]);
    expect(groupSyncRows(scan)).toEqual({
      positions: [
        { position: '0', codes: ['SRC1-BEFORE-SYNC1'] },
        { position: '3', codes: ['SRC3-PAST-SYNC3'] },
      ],
      unassigned: ['NO-CENTER'],
    });
  });

  it('ignores codes until SYNC-1 is read, and follows a re-read SYNC', () => {
    const pallets = [code('PAL-1', '1', 4800), code('PAL-2', '1', 4773)];
    let scan = mergeSyncCodes([], pallets);
    expect(scan).toEqual([]);

    // SYNC-2 and SYNC-3 are kept, but don't start the scan.
    scan = mergeSyncCodes(scan, [syncPacket[0], syncPacket[1], ...pallets]);
    expect(scan.map((c) => c.content)).toEqual(['SYNC-3', 'SYNC-2']);

    scan = mergeSyncCodes(scan, [syncPacket[2]]);
    expect(groupSyncRows(scan).positions).toEqual([]);

    scan = mergeSyncCodes(scan, pallets);
    expect(groupSyncRows(scan).positions).toEqual([
      { position: '1', codes: ['PAL-1', 'PAL-2'] },
    ]);

    // SYNC-1 read again at a smaller x: both codes are now before it.
    scan = mergeSyncCodes(scan, [code('SYNC-1', '1', 4700)]);
    expect(groupSyncRows(scan).positions).toEqual([
      { position: '0', codes: ['PAL-1', 'PAL-2'] },
    ]);
  });

  it('keeps one entry per SYNC and per code per source across repeated packets', () => {
    let scan = mergeSyncCodes([], [...syncPacket, ...codesPacket]);
    scan = mergeSyncCodes(scan, [...syncPacket, ...codesPacket]);
    expect(scan).toHaveLength(5);
  });

  it('lists a code read by two sources once, in the row one of them lands in', () => {
    const scan = mergeSyncCodes(syncPacket, [
      { content: 'PAL-1', source: '3', added: false }, // no center
      code('PAL-1', '1', 4800), // row 1
    ]);
    expect(groupSyncRows(scan)).toEqual({
      positions: [{ position: '1', codes: ['PAL-1'] }],
      unassigned: [],
    });
  });
});

describe('grouping mode setting', () => {
  beforeEach(() => {
    localStorage.clear();
    useTcpStore.setState({
      groupingMode: 'position',
      messages: [],
      importPlan: null,
      validation: null,
    });
  });

  it('persists the chosen mode and resets the scan', async () => {
    const store = useTcpStore.getState();
    await store.addMessage(
      'cam',
      'received',
      JSON.stringify({ codes: codesPacket }),
    );
    expect(useTcpStore.getState().messages).toHaveLength(1);

    store.setGroupingMode('sync');
    expect(localStorage.getItem('groupingMode')).toBe('sync');
    expect(useTcpStore.getState().groupingMode).toBe('sync');
    expect(useTcpStore.getState().messages).toHaveLength(0);
  });

  it('validates a two-column sync scan against a plan keyed by place codes', async () => {
    const store = useTcpStore.getState();
    store.setGroupingMode('sync');
    const send = (codes: CodeEntry[]) =>
      store.addMessage(
        'cam',
        'received',
        JSON.stringify({ totalCodesRead: codes.length, codes, matchedSuffix: 'C' }),
      );
    await send(syncPacket);
    await send([
      code('A1-04-01-C', '1', 4800),
      code('PAL-0', '1', 4850),
      code('PAL-1', '1', 4700),
    ]);
    await send([code('A1-05-01-C', '1', 4800), code('PAL-2', '1', 4700)]);
    store.importPlanFromFile(
      'A1-04-00-C;PAL-0\nA1-04-01-C;PAL-1\nA1-05-01-C;PAL-2\n',
      'rows.csv',
    );

    const result = store.runValidation();
    expect(result?.ok).toBe(true);
    expect(result?.counts.matched).toBe(3);
  });

  it('starts a sync scan with the camera packet that reads SYNC-1', async () => {
    const store = useTcpStore.getState();
    store.setGroupingMode('sync');
    const send = (codes: CodeEntry[]) =>
      store.addMessage('cam', 'received', JSON.stringify({ codes }));
    const scanned = () =>
      groupSyncRows(useTcpStore.getState().messages[0].content);

    await send([code('A1-03-01-C', '1', 4654), code('EARLY', '1', 4000)]);
    expect(useTcpStore.getState().messages[0].content).toEqual([]);

    await store.addMessage(
      'cam',
      'received',
      '{"totalCodesRead":5,"codes":[{"content":"A1-04-01-C","source":"1","center":{"x":4654,"y":2170}},{"content":"A1-04-00-C","source":"1","center":{"x":4631,"y":2618}},{"content":"SYNC-3","source":"3","center":{"x":2131,"y":1157}},{"content":"SYNC-2","source":"1","center":{"x":589,"y":1189}},{"content":"SYNC-1","source":"1","center":{"x":4669,"y":1261}}],"matchedSuffix":"C","image":{"name":"1","index":42,"creationTime":1676019}}',
    );
    expect(useTcpStore.getState().messages[0].content).toHaveLength(5);

    await send([code('A1-04-01-C', '1', 4654), code('PAL-1', '1', 4000)]);
    expect(scanned()).toEqual({
      positions: [{ position: 'A1-04-01-C', codes: ['PAL-1'] }],
      unassigned: [],
    });
  });

  it('still groups by 7-digit position codes in position mode', async () => {
    await loadMockScan(mockScenarioByName('perfect')!);
    const store = useTcpStore.getState();
    store.importPlanFromFile(
      fs.readFileSync(path.join(__dirname, '../../../../mock-plan.csv'), 'utf8'),
      'mock-plan.csv',
    );

    const result = store.runValidation();
    expect(result?.ok).toBe(true);
    expect(result?.counts.positionsOk).toBe(5);
    expect(result?.counts.matched).toBe(14);
  });
});

describe('position code pattern setting', () => {
  beforeEach(() => {
    localStorage.clear();
    useTcpStore.setState({
      groupingMode: 'position',
      markerPattern: DEFAULT_MARKER_PATTERN,
      messages: [],
      importPlan: null,
      validation: null,
    });
    setMarkerPattern(DEFAULT_MARKER_PATTERN);
  });

  afterAll(() => setMarkerPattern(DEFAULT_MARKER_PATTERN));

  it('groups by a custom pattern instead of the 7-digit default', () => {
    setMarkerPattern('^POS-[A-Z]+$');
    const scan = mergeCodeGroups(
      [],
      [
        code('PAL-1', '1', 100),
        code('POS-AB', '1', 200),
        code('1234567', '1', 300), // no longer a position
        code('POS-CD', '1', 400),
      ],
    );
    expect(groupScannedCodes(scan)).toEqual({
      positions: [
        { position: 'POS-AB', codes: ['PAL-1'] },
        { position: 'POS-CD', codes: ['1234567'] },
      ],
      unassigned: [],
    });
  });

  it('persists the pattern and resets the scan', async () => {
    const store = useTcpStore.getState();
    await store.addMessage(
      'cam',
      'received',
      JSON.stringify({ codes: [code('1234567', '1', 100)] }),
    );
    expect(useTcpStore.getState().messages).toHaveLength(1);

    store.setMarkerPattern('^POS-\\d+$');
    expect(localStorage.getItem('markerPattern')).toBe('^POS-\\d+$');
    expect(useTcpStore.getState().markerPattern).toBe('^POS-\\d+$');
    expect(useTcpStore.getState().messages).toHaveLength(0);
  });

  it('rejects an invalid pattern and keeps the previous one in force', () => {
    const store = useTcpStore.getState();
    store.setMarkerPattern('^POS-[0-9]+$');
    expect(() => store.setMarkerPattern('^POS-[0-9+$')).toThrow();

    expect(useTcpStore.getState().markerPattern).toBe('^POS-[0-9]+$');
    expect(localStorage.getItem('markerPattern')).toBe('^POS-[0-9]+$');
    expect(
      groupScannedCodes([{ content: 'POS-12' }, { content: 'PAL-1' }]),
    ).toEqual({
      positions: [{ position: 'POS-12', codes: ['PAL-1'] }],
      unassigned: [],
    });
  });
});

describe('pallet code pattern setting', () => {
  const send = (codes: CodeEntry[]) =>
    useTcpStore
      .getState()
      .addMessage('cam', 'received', JSON.stringify({ codes }));
  const saved = () =>
    useTcpStore.getState().messages[0].content.map((c) => c.content);

  beforeEach(() => {
    localStorage.clear();
    useTcpStore.setState({
      groupingMode: 'position',
      palletPattern: '',
      messages: [],
      importPlan: null,
      validation: null,
    });
    setPalletPattern('');
  });

  afterAll(() => setPalletPattern(''));

  it('keeps every code while the pattern is empty', async () => {
    await send([code('12asd12das', '1', 100), code('1234567', '1', 200)]);
    expect(saved()).toEqual(['1234567', '12asd12das']);
  });

  it('drops pallet codes that do not match in sync mode, keeping SYNC and place codes', async () => {
    const store = useTcpStore.getState();
    store.setGroupingMode('sync');
    store.setPalletPattern('^B[0-9]{9}$');
    await send(syncPacket);
    await send([
      code('A1-04-01-C', '1', 4800),
      code('B000016420', '1', 4700),
      code('12asd12das', '1', 4650),
    ]);

    expect(groupSyncRows(useTcpStore.getState().messages[0].content)).toEqual({
      positions: [{ position: 'A1-04-01-C', codes: ['B000016420'] }],
      unassigned: [],
    });
  });

  it('drops pallet codes that do not match in position mode, keeping positions', async () => {
    useTcpStore.getState().setPalletPattern('^B[0-9]{9}$');
    await send([
      code('B000016420', '1', 100),
      code('12asd12das', '1', 150),
      code('1234567', '1', 200),
    ]);
    expect(saved()).toEqual(['1234567', 'B000016420']);
  });

  it('persists the pattern and resets the scan', async () => {
    await send([code('B000016420', '1', 100)]);
    useTcpStore.getState().setPalletPattern('^B\\d{9}$');

    expect(localStorage.getItem('palletPattern')).toBe('^B\\d{9}$');
    expect(useTcpStore.getState().palletPattern).toBe('^B\\d{9}$');
    expect(useTcpStore.getState().messages).toHaveLength(0);
  });

  it('rejects an invalid pattern and keeps the previous one in force', async () => {
    const store = useTcpStore.getState();
    store.setPalletPattern('^B[0-9]{9}$');
    expect(() => store.setPalletPattern('^B[0-9{9}$')).toThrow();

    expect(useTcpStore.getState().palletPattern).toBe('^B[0-9]{9}$');
    expect(localStorage.getItem('palletPattern')).toBe('^B[0-9]{9}$');
    await send([code('B000016420', '1', 100), code('12asd12das', '1', 150)]);
    expect(saved()).toEqual(['B000016420']);
  });
});

describe('place code setting', () => {
  // The camera's FL codes: the digit after the letter is the row number,
  // FL069C00439 is row 0 and FL069C10439 row 1.
  const flCodes = {
    pattern: '^FL\\d{3}([AC])\\d{5}$',
    rowStart: 7,
    rowLength: 1,
    firstRowNumber: 0,
  };

  beforeEach(() => {
    localStorage.clear();
    useTcpStore.setState({
      groupingMode: 'sync',
      placeCode: DEFAULT_PLACE_CODE,
      messages: [],
      importPlan: null,
      validation: null,
    });
    setPlaceCode(DEFAULT_PLACE_CODE);
  });

  afterAll(() => setPlaceCode(DEFAULT_PLACE_CODE));

  it('finds the row number at the row position', () => {
    setPlaceCode({
      pattern: '^R\\d{3}-COL[A-Z]$',
      rowStart: 2,
      rowLength: 3,
      firstRowNumber: 0,
    });
    const scan = scanOf(syncPacket, [
      code('R001-COLB', '1', 4800),
      code('R000-COLB', '1', 4800),
      code('PAL-0', '1', 4850),
      code('PAL-1', '1', 4700),
      code('A1-04-01-C', '1', 4650), // no longer a place code
    ]);
    expect(groupSyncRows(scan)).toEqual({
      positions: [
        { position: 'R000-COLB', codes: ['PAL-0'] },
        { position: 'R001-COLB', codes: ['PAL-1', 'A1-04-01-C'] },
      ],
      unassigned: [],
    });
  });

  it('names a row by its place code as read, or writes its number into another', () => {
    setPlaceCode(flCodes);
    const scan = scanOf(syncPacket, [
      code('FL069C10439', '1', 3755),
      code('FL069C20439', '1', 3735),
      code('PAL-0', '1', 4850),
      code('PAL-1', '1', 4700),
      code('PAL-2', '2', 1694),
      code('PAL-3', '3', 100),
    ]);
    expect(groupSyncRows(scan).positions).toEqual([
      { position: 'FL069C00439', codes: ['PAL-0'] },
      { position: 'FL069C10439', codes: ['PAL-1'] },
      { position: 'FL069C20439', codes: ['PAL-2'] },
      { position: 'FL069C30439', codes: ['PAL-3'] },
    ]);
  });

  it('uses the place code read for a row even when the photo labels differ', () => {
    setPlaceCode(flCodes);
    const scan = scanOf(syncPacket, [
      code('FL069A20706', '1', 3755),
      code('FL069A10533', '1', 3735),
      code('PAL-1', '1', 4700),
      code('PAL-2', '2', 1694),
    ]);
    expect(groupSyncRows(scan).positions).toEqual([
      { position: 'FL069A10533', codes: ['PAL-1'] },
      { position: 'FL069A20706', codes: ['PAL-2'] },
    ]);
  });

  it('puts the pallet of a camera packet under its row label', async () => {
    const store = useTcpStore.getState();
    store.setPlaceCode(flCodes);
    await store.addMessage(
      'cam',
      'received',
      JSON.stringify({ codes: syncPacket }),
    );
    await store.addMessage(
      'cam',
      'received',
      String.raw`{"totalCodesRead":4,"codes":[{"content":"01053973566224023302000350240212103492\u001d400C13594553\u001d9383515\u001d9412048","source":"3","center":{"x":3980,"y":2600}},{"content":"FL069A20706","source":"1","center":{"x":3755,"y":636}},{"content":"FL069A10533","source":"1","center":{"x":3735,"y":1964}},{"content":"FL069A30366","source":"2","center":{"x":1694,"y":2152}}],"syncTriggered":false,"matchedSuffix":"A","image":{"name":"1","index":116,"creationTime":9560304}}`,
    );
    expect(
      groupSyncRows(useTcpStore.getState().messages[0].content).positions,
    ).toEqual([
      {
        position: 'FL069A20706',
        codes: [
          '01053973566224023302000350240212103492\u001d400C13594553\u001d9383515\u001d9412048',
        ],
      },
    ]);
  });

  it('persists the settings and resets the scan', async () => {
    const store = useTcpStore.getState();
    await store.addMessage(
      'cam',
      'received',
      JSON.stringify({ codes: syncPacket }),
    );
    expect(useTcpStore.getState().messages).toHaveLength(1);

    store.setPlaceCode(flCodes);
    expect(JSON.parse(localStorage.getItem('placeCode')!)).toEqual(flCodes);
    expect(useTcpStore.getState().placeCode).toEqual(flCodes);
    expect(useTcpStore.getState().messages).toHaveLength(0);
  });

  it('rejects invalid settings and keeps the previous ones', () => {
    const store = useTcpStore.getState();
    expect(() =>
      store.setPlaceCode({ ...flCodes, pattern: '^FL\\d{3}([AC]\\d{5}$' }),
    ).toThrow();
    expect(() => store.setPlaceCode({ ...flCodes, rowStart: 0 })).toThrow();
    expect(() => store.setPlaceCode({ ...flCodes, rowLength: 0 })).toThrow();
    expect(() =>
      store.setPlaceCode({ ...flCodes, firstRowNumber: -1 }),
    ).toThrow();
    expect(() => store.setPlaceCode({ ...flCodes, rowStart: 1.5 })).toThrow();
    expect(() => store.setPlaceCode({ ...flCodes, rowLength: NaN })).toThrow();

    expect(useTcpStore.getState().placeCode).toEqual(DEFAULT_PLACE_CODE);
    expect(localStorage.getItem('placeCode')).toBeNull();
    expect(
      groupSyncRows(
        scanOf(syncPacket, [
          code('A1-04-01-C', '1', 4800),
          code('PAL-1', '1', 4700),
          code('PAL-2', '1', 300),
        ]),
      ).positions,
    ).toEqual([
      { position: 'A1-04-01-C', codes: ['PAL-1'] },
      { position: 'A1-04-02-C', codes: ['PAL-2'] },
    ]);
  });
});
