import { parseImportPlan, scanToCsv } from '../importPlan';

describe('scanToCsv', () => {
  const scanned = {
    positions: [
      { position: '1234567', codes: ['PAL-1', 'PAL-2'] },
      { position: '1234568', codes: [] },
    ],
    unassigned: ['PAL-3'],
  };

  it('writes one row per code under its position', () => {
    expect(scanToCsv(scanned)).toBe(
      [
        'position;pallet',
        '1234567;PAL-1',
        '1234567;PAL-2',
        '1234568;',
        ';PAL-3',
        '',
      ].join('\n'),
    );
  });

  it('imports back as a plan of the positions with codes', () => {
    const plan = parseImportPlan(scanToCsv(scanned), 'scan.csv');
    expect(plan.positions).toEqual([
      { position: '1234567', pallets: ['PAL-1', 'PAL-2'] },
    ]);
  });
});
