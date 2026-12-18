// Mock camera packets for testing the import-plan validation without a scanner.
//
// A packet has the exact shape the sensor sends over TCP; the store only reads
// `codes[].content / center / source / corners` (see useTcpStore.addMessage).
//
// Geometry rules these mocks obey (see mergeCodeGroups in ./codeGroups):
//   - A positionCode is a code of exactly 7 digits. Everything else is a pallet.
//   - The positionCode sits to the RIGHT of the pallets it owns: a pallet joins
//     the nearest marker with marker.x >= pallet.x *in its own source*.
//   - A pallet whose own source read no marker falls back to the nearest marker
//     in the packet from any source (x is not comparable across sensors).
//
// Every scenario below is paired with mock-plan.csv in the project root; import
// that file first, then feed a scenario and hit Validate.

import useTcpStore from '../useTcpStore';

export type MockCode = {
  content: string;
  source: string;
  center?: { x: number; y: number };
  corners?: { x: number; y: number }[];
};

export type CameraPacket = {
  totalCodesRead: number;
  codes: MockCode[];
  image: { name: string; index: number; creationTime: number };
};

export type MockScenario = {
  name: string;
  // What the scan does differently.
  description: string;
  // What Validate reports for it, verified against the real pipeline.
  expected: string;
  packets: CameraPacket[];
};

const code = (
  content: string,
  x: number,
  source = '3',
  y = 2500,
): MockCode => ({ content, source, center: { x, y } });

const packet = (index: number, codes: MockCode[]): CameraPacket => ({
  totalCodesRead: codes.length,
  codes,
  image: {
    name: codes[0]?.source ?? '3',
    index,
    creationTime: 1136876 + index * 940,
  },
});

// Positions 1234567 + 1234568, scanned exactly as planned.
const headOk = packet(1, [
  code('L0000000J99B', 400),
  code('10021614033922', 600),
  code('9003190079', 800),
  code('1234567', 1000),
  code('L0000000KSFO', 1200),
  code('10021614033923', 1400),
  code('1234568', 1600),
]);

// Positions 1234569 / 1234570 / 1234571, scanned exactly as planned. Reused by
// every scenario so each one's differences stay confined to the head packet.
const tailOk = packet(2, [
  code('L0000000KSFP', 400),
  code('9003190080', 550),
  code('10021614033924', 700),
  code('L0000000KSFQ', 850),
  code('1234569', 1000),
  code('L0000000KSFR', 1200),
  code('9003190081', 1400),
  code('1234570', 1600),
  code('L0000000KSFS', 1800),
  code('10021614033925', 2000),
  code('9003190082', 2200),
  code('1234571', 2400),
]);

export const mockScenarios: MockScenario[] = [
  {
    name: 'perfect',
    description:
      'Everything scanned where the plan says. 5/5 positions ok, no differences.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected: 'ok - 5/5 positions, 14 matched',
    packets: [headOk, tailOk],
  },

  {
    name: 'splitAcrossPackets',
    description:
      'Same result as "perfect", but 1234567 arrives in two packets — the ' +
      'second re-sends the marker and adds one more pallet. Codes accumulate ' +
      'per position instead of the later packet overwriting the earlier one. ' +
      'Note the panel orders positions by marker x, not by arrival.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected: 'ok - 5/5 positions, 14 matched',
    packets: [
      packet(10, [
        code('L0000000J99B', 500),
        code('10021614033922', 700),
        code('1234567', 900),
      ]),
      packet(11, [
        code('9003190079', 600),
        code('1234567', 800),
        code('L0000000KSFO', 1000),
        code('10021614033923', 1200),
        code('1234568', 1400),
      ]),
      tailOk,
    ],
  },

  {
    name: 'sensorOverlap',
    description:
      'Two sensors see the same pallet. Sensor 1 reads L0000000J99B to the ' +
      'right of its own marker (so it would be unassigned there), sensor 3 ' +
      'reads it under 1234567. The assigned occurrence wins and the duplicate ' +
      'is dropped — still 5/5 ok.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected: 'ok - 5/5 positions, 14 matched',
    packets: [
      packet(20, [
        code('10021614033922', 400, '3'),
        code('9003190079', 600, '3'),
        code('L0000000J99B', 800, '3'),
        code('1234567', 1000, '3'),
        code('L0000000KSFO', 1600, '1'),
        code('10021614033923', 1800, '1'),
        code('1234568', 2000, '1'),
        code('L0000000J99B', 2500, '1'),
      ]),
      tailOk,
    ],
  },

  {
    name: 'crossSourceFallback',
    description:
      'Sensor 2 reads one pallet but saw no marker of its own, so it cannot ' +
      'compare x with sensor 3. It falls back to the nearest marker in the ' +
      'packet from any source — the group spans both sensors. Still 5/5 ok.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected: 'ok - 5/5 positions, 14 matched',
    packets: [
      packet(30, [
        code('L0000000J99B', 400, '3'),
        code('10021614033922', 600, '3'),
        code('1234567', 1000, '3'),
        code('9003190079', 1050, '2'),
        code('L0000000KSFO', 1200, '3'),
        code('10021614033923', 1400, '3'),
        code('1234568', 1600, '3'),
      ]),
      tailOk,
    ],
  },

  {
    name: 'missingPallet',
    description:
      '9003190079 was never read (bad label, wrapped pallet). 1234567 is a ' +
      'mismatch with 1 missing pallet and no foundAt — it is nowhere in the scan.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected:
      'not ok - 4/5 ok; 1234567 mismatch, missing 9003190079 with no foundAt',
    packets: [
      packet(40, [
        code('L0000000J99B', 400),
        code('10021614033922', 600),
        code('1234567', 1000),
        code('L0000000KSFO', 1200),
        code('10021614033923', 1400),
        code('1234568', 1600),
      ]),
      tailOk,
    ],
  },

  {
    name: 'swappedPallet',
    description:
      '9003190079 belongs on 1234567 but sits on 1234568. One physical error ' +
      'reads as two linked findings: missing on 1234567 (foundAt 1234568) and ' +
      'extra on 1234568 (foundAt 1234567).',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected:
      'not ok - 3/5 ok; 1234567 missing 9003190079 (foundAt 1234568), 1234568 extra 9003190079 (foundAt 1234567)',
    packets: [
      packet(50, [
        code('L0000000J99B', 400),
        code('10021614033922', 600),
        code('1234567', 1000),
        code('L0000000KSFO', 1200),
        code('10021614033923', 1400),
        code('9003190079', 1500),
        code('1234568', 1600),
      ]),
      tailOk,
    ],
  },

  {
    name: 'extraPallet',
    description:
      'A pallet nobody planned (L0000000XTRA) is standing on 1234568. Extra ' +
      'with no foundAt — the plan does not know the code at all.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected: 'not ok - 4/5 ok; 1234568 extra L0000000XTRA with no foundAt',
    packets: [
      packet(60, [
        code('L0000000J99B', 400),
        code('10021614033922', 600),
        code('9003190079', 800),
        code('1234567', 1000),
        code('L0000000KSFO', 1200),
        code('10021614033923', 1400),
        code('L0000000XTRA', 1500),
        code('1234568', 1600),
      ]),
      tailOk,
    ],
  },

  {
    name: 'positionNotScanned',
    description:
      'The camera never saw 1234568 at all (skipped bay, blocked view). The ' +
      'position is reported notScanned with both its pallets missing.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected: 'not ok - 4/5 ok; 1234568 notScanned, 2 missing',
    packets: [
      packet(70, [
        code('L0000000J99B', 400),
        code('10021614033922', 600),
        code('9003190079', 800),
        code('1234567', 1000),
      ]),
      tailOk,
    ],
  },

  {
    name: 'unexpectedPosition',
    description:
      'Marker 7654321 is not in the plan but was scanned with two pallets — ' +
      'reported as an unexpected position, its pallets listed as extra.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected: 'not ok - 5/6 ok; 7654321 unexpected with 2 extra',
    packets: [
      packet(80, [
        code('L0000000J99B', 400),
        code('10021614033922', 600),
        code('9003190079', 800),
        code('1234567', 1000),
        code('L0000000KSFO', 1200),
        code('10021614033923', 1400),
        code('1234568', 1600),
        code('L0000000WRNG', 1800),
        code('10021614039999', 2000),
        code('7654321', 2200),
      ]),
      tailOk,
    ],
  },

  {
    name: 'unassignedPallet',
    description:
      'A planned pallet sits to the right of every marker its sensor read, so ' +
      'there is no position to attach it to. It lands in the "no position" ' +
      'bucket: 1234567 misses it AND it shows up as unassigned. Any unassigned ' +
      'code forces the whole validation to fail.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected:
      'not ok - 4/5 ok; 1234567 missing 9003190079, unassigned [9003190079]',
    packets: [
      packet(90, [
        code('L0000000J99B', 400),
        code('10021614033922', 600),
        code('1234567', 1000),
        code('L0000000KSFO', 1200),
        code('10021614033923', 1400),
        code('1234568', 1600),
        code('9003190079', 2000),
      ]),
      tailOk,
    ],
  },

  {
    name: 'markerWithoutGeometry',
    description:
      'Marker 1234568 arrives with no center, and one pallet arrives with no ' +
      'center either. A marker without x cannot be placed, so it is dropped ' +
      'entirely and the pallets it should have owned are orphaned into the ' +
      '"no position" bucket — 1234568 comes back notScanned.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected:
      'not ok - 4/5 ok; 1234568 notScanned, unassigned [L0000000KSFO, 10021614033923]',
    packets: [
      packet(100, [
        code('L0000000J99B', 400),
        code('10021614033922', 600),
        code('9003190079', 800),
        code('1234567', 1000),
        code('L0000000KSFO', 1200),
        { content: '10021614033923', source: '3' },
        { content: '1234568', source: '3' },
      ]),
      tailOk,
    ],
  },

  {
    name: 'caseAndWhitespace',
    description:
      'Codes come back lowercase and padded with spaces. Matching is ' +
      'case-insensitive and trimmed, so this still validates 5/5 ok.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected: 'ok - 5/5 positions, 14 matched',
    packets: [
      packet(110, [
        code('  l0000000j99b  ', 400),
        code('10021614033922', 600),
        code('9003190079', 800),
        code(' 1234567 ', 1000),
        code('l0000000ksfo', 1200),
        code('10021614033923', 1400),
        code('1234568', 1600),
      ]),
      tailOk,
    ],
  },

  {
    name: 'duplicateInPacket',
    description:
      'The same pallet is read twice in one packet at different x. First ' +
      'occurrence wins, the second is dropped — still 5/5 ok.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected: 'ok - 5/5 positions, 14 matched',
    packets: [
      packet(120, [
        code('L0000000J99B', 400),
        code('10021614033922', 600),
        code('9003190079', 800),
        code('9003190079', 850),
        code('1234567', 1000),
        code('L0000000KSFO', 1200),
        code('10021614033923', 1400),
        code('1234568', 1600),
      ]),
      tailOk,
    ],
  },

  {
    name: 'noMarkerAtAll',
    description:
      'A real packet as the sensor sent it — four pallets, no 7-digit code ' +
      'anywhere. With no marker in the packet nothing can be positioned, so ' +
      'every code lands unassigned.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected:
      'not ok - 0/5 ok; every position notScanned, 14 missing, 4 unassigned',
    packets: [
      {
        totalCodesRead: 2,
        codes: [
          {
            content: 'L0000000KSFO',
            source: '3',
            center: { x: 2885, y: 2562 },
          },
          {
            content: '10021614033922',
            source: '3',
            center: { x: 1227, y: 2695 },
          },
          {
            content: 'L0000000J99B',
            source: '1',
            center: { x: 1789, y: 1766 },
          },
          { content: '9003190079', source: '3', center: { x: 1842, y: 1888 } },
        ],
        image: { name: '3', index: 89, creationTime: 1136876 },
      },
    ],
  },

  {
    name: 'warehouseReality',
    description:
      'Everything at once: a swap between 1234567 and 1234568, a duplicate ' +
      'read of L0000000J99B across two sensors, 1234570 never scanned, and ' +
      'two pallets standing right of every marker their sensor saw - the ' +
      'unplanned L0000000XTRA and 10021614033924, which the plan wants on ' +
      '1234569. Both float into the no-position bucket rather than ' +
      'attaching to a position.',
    // Verified against parseImportPlan + mergeCodeGroups + validateAgainstPlan:
    expected:
      'not ok - 1/5 ok; swap on 1234567/1234568, 1234569 missing 10021614033924, 1234570 notScanned, unassigned [L0000000XTRA, 10021614033924]',
    packets: [
      packet(130, [
        code('L0000000J99B', 400, '3'),
        code('10021614033922', 600, '3'),
        code('1234567', 1000, '3'),
        code('L0000000J99B', 1100, '1'),
        code('L0000000KSFO', 1200, '3'),
        code('10021614033923', 1400, '3'),
        code('9003190079', 1500, '3'),
        code('1234568', 1600, '3'),
        code('L0000000XTRA', 1800, '3'),
        code('10021614033924', 2400, '3'),
      ]),
      packet(131, [
        code('L0000000KSFP', 400),
        code('9003190080', 550),
        code('L0000000KSFQ', 850),
        code('1234569', 1000),
        code('L0000000KSFS', 1800),
        code('10021614033925', 2000),
        code('9003190082', 2200),
        code('1234571', 2400),
      ]),
    ],
  },
];

export const mockScenarioByName = (name: string): MockScenario | undefined =>
  mockScenarios.find((s) => s.name === name);

/**
 * Feed a scenario into the store as if the sensor had sent it.
 *
 * addMessage takes the raw JSON string it would get off the TCP socket, and
 * merges into the last message when the connectionId matches - so the scan is
 * reset first, otherwise the packets pile on top of whatever was scanned before.
 */
export async function loadMockScan(
  scenario: MockScenario,
  connectionId = 'mock',
): Promise<void> {
  const store = useTcpStore.getState();
  store.resetState();
  // Sequential on purpose: each packet merges into the message the previous one
  // produced, so they cannot be sent in parallel.
  // eslint-disable-next-line no-restricted-syntax
  for (const p of scenario.packets) {
    // eslint-disable-next-line no-await-in-loop
    await store.addMessage(connectionId, 'received', JSON.stringify(p));
  }
}

// Dev only: exposes the scenarios on the DevTools console as `mockScan`.
// App.tsx imports this module for the side effect; nothing is attached to
// window unless NODE_ENV is development.
declare global {
  interface Window {
    mockScan?: {
      list: () => string[];
      load: (name: string) => Promise<void>;
      scenarios: MockScenario[];
    };
  }
}

if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
  window.mockScan = {
    list: () => mockScenarios.map((s) => `${s.name} - ${s.expected}`),
    load: async (name: string) => {
      const scenario = mockScenarioByName(name);
      if (!scenario) {
        throw new Error(
          `No scenario "${name}". Run mockScan.list() for names.`,
        );
      }
      await loadMockScan(scenario);
      // eslint-disable-next-line no-console
      console.log(
        `[mockScan] ${scenario.name} loaded - expect: ${scenario.expected}`,
      );
    },
    scenarios: mockScenarios,
  };
}
