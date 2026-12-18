// Import plan: the expected content of a scan, loaded from a file before the
// scan starts and compared against what was actually scanned.
//
// Fixed file structure — one row per pallet, two columns:
//
//   position;pallet
//   1234567;PAL-0001
//   1234567;PAL-0002
//   1234568;PAL-0003
//
// A position repeats on as many rows as it has pallets (position has x pallets).
// Accepted separators: ';', ',' or tab. A header row ("position", "pallet" /
// "pozice", "paleta") is optional and skipped when present. Blank lines and
// lines starting with '#' are ignored.

export type PlanPosition = {
  position: string;
  pallets: string[];
};

export type ImportPlan = {
  fileName: string;
  importedAt: string;
  positions: PlanPosition[];
  totalPallets: number;
  // Non-fatal problems found while parsing (bad rows, duplicates).
  warnings: string[];
};

// Codes are compared case-insensitively and whitespace-trimmed; the original
// spelling is kept for display.
export const normalizeCode = (value: string): string =>
  String(value ?? '')
    .trim()
    .toUpperCase();

const SEPARATOR_REGEX = /[;,\t]/;

const HEADER_POSITION = ['position', 'pozice', 'pozice/position', 'místo'];
const HEADER_PALLET = ['pallet', 'paleta', 'palette', 'pallets', 'palety'];

const isHeaderRow = (cells: string[]): boolean => {
  const a = cells[0]?.trim().toLowerCase() ?? '';
  const b = cells[1]?.trim().toLowerCase() ?? '';
  return HEADER_POSITION.includes(a) && HEADER_PALLET.includes(b);
};

export class ImportPlanError extends Error {}

/**
 * Parse the fixed two-column structure into positions with their pallets.
 * Throws ImportPlanError when the file yields no usable row at all; recoverable
 * problems (malformed or duplicate rows) are collected into `warnings`.
 */
export function parseImportPlan(text: string, fileName: string): ImportPlan {
  const lines = String(text ?? '')
    .replace(/^\uFEFF/, '') // strip BOM so the first position isn't corrupted
    .split(/\r\n|\r|\n/);

  const warnings: string[] = [];
  const order: string[] = []; // position keys, in file order
  const byPosition = new Map<string, { label: string; pallets: string[] }>();
  const seenPallets = new Map<string, string>(); // pallet key -> position label

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) return;

    const cells = line.split(SEPARATOR_REGEX).map((c) => c.trim());
    if (index === 0 && isHeaderRow(cells)) return;

    const [position, pallet] = cells;
    if (!position || !pallet) {
      warnings.push(
        `Line ${index + 1}: expected "position;pallet", got "${line}"`,
      );
      return;
    }

    const positionKey = normalizeCode(position);
    const palletKey = normalizeCode(pallet);

    if (!byPosition.has(positionKey)) {
      byPosition.set(positionKey, { label: position, pallets: [] });
      order.push(positionKey);
    }

    const existingAt = seenPallets.get(palletKey);
    if (existingAt !== undefined) {
      warnings.push(
        `Line ${index + 1}: pallet "${pallet}" already listed at position "${existingAt}", row skipped`,
      );
      return;
    }

    seenPallets.set(palletKey, byPosition.get(positionKey)!.label);
    byPosition.get(positionKey)!.pallets.push(pallet);
  });

  if (order.length === 0) {
    throw new ImportPlanError(
      'No valid rows found. Expected lines in the form "position;pallet".',
    );
  }

  const positions: PlanPosition[] = order.map((key) => ({
    position: byPosition.get(key)!.label,
    pallets: byPosition.get(key)!.pallets,
  }));

  return {
    fileName,
    importedAt: new Date().toISOString(),
    positions,
    totalPallets: positions.reduce((sum, p) => sum + p.pallets.length, 0),
    warnings,
  };
}

/**
 * Write a scan in the structure parseImportPlan reads - one row per code, the
 * position repeated on each - so an export can be imported back as a plan. A
 * position where nothing was found gets one row with an empty pallet, and codes
 * without a position get an empty position; the import skips both rows.
 */
export function scanToCsv(scanned: {
  positions: { position: string; codes: string[] }[];
  unassigned: string[];
}): string {
  const rows = ['position;pallet'];
  scanned.positions.forEach(({ position, codes }) => {
    if (codes.length === 0) rows.push(`${position};`);
    codes.forEach((code) => rows.push(`${position};${code}`));
  });
  scanned.unassigned.forEach((code) => rows.push(`;${code}`));
  return `${rows.join('\n')}\n`;
}

export type PalletIssue = {
  pallet: string;
  // Set when the pallet was expected here but scanned under another position.
  foundAt?: string;
};

export type PositionResult = {
  position: string;
  status: 'ok' | 'mismatch' | 'notScanned' | 'unexpected';
  expected: string[];
  scanned: string[];
  matched: string[];
  // Expected here, not scanned here (foundAt set when scanned elsewhere).
  missing: PalletIssue[];
  // Scanned here but not expected here (foundAt = position the plan lists it at).
  extra: PalletIssue[];
};

export type ValidationResult = {
  ok: boolean;
  validatedAt: string;
  fileName: string;
  positions: PositionResult[];
  // Codes scanned without any position marker.
  unassigned: string[];
  counts: {
    expectedPallets: number;
    scannedPallets: number;
    matched: number;
    missing: number;
    extra: number;
    positionsOk: number;
    positionsTotal: number;
  };
};

/**
 * Compare a scan against the imported plan.
 *
 * Every position from the plan is reported (a position that was never scanned
 * is `notScanned`), plus any position that was scanned but is absent from the
 * plan (`unexpected`). A pallet expected at position A but scanned at position B
 * shows up twice — as `missing` on A and `extra` on B — with `foundAt` naming
 * the other side, so a swap reads as one problem rather than two unrelated ones.
 */
export function validateAgainstPlan(
  plan: ImportPlan,
  scanned: {
    positions: { position: string; codes: string[] }[];
    unassigned: string[];
  },
): ValidationResult {
  const scannedByPosition = new Map<string, string[]>();
  // Normalized codes already taken per position. Kept alongside the display
  // list so the union below is a Set lookup per code rather than a rescan of
  // the bucket - the difference between linear and quadratic on a wide bay.
  const scannedKeysByPosition = new Map<string, Set<string>>();
  for (const group of scanned.positions) {
    const key = normalizeCode(group.position);
    const bucket = scannedByPosition.get(key) ?? [];
    const bucketKeys = scannedKeysByPosition.get(key) ?? new Set<string>();
    // The same position can appear in several packets; union its codes.
    for (const code of group.codes) {
      const codeKey = normalizeCode(code);
      if (!bucketKeys.has(codeKey)) {
        bucketKeys.add(codeKey);
        bucket.push(code);
      }
    }
    scannedByPosition.set(key, bucket);
    scannedKeysByPosition.set(key, bucketKeys);
  }

  // Where each pallet was scanned / is expected, for the foundAt cross-reference.
  const scannedPalletAt = new Map<string, string>();
  for (const [key, codes] of scannedByPosition) {
    for (const code of codes) {
      if (!scannedPalletAt.has(normalizeCode(code))) {
        scannedPalletAt.set(normalizeCode(code), key);
      }
    }
  }
  const expectedPalletAt = new Map<string, string>();
  for (const p of plan.positions) {
    for (const pallet of p.pallets) {
      expectedPalletAt.set(normalizeCode(pallet), normalizeCode(p.position));
    }
  }

  const results: PositionResult[] = [];

  for (const planned of plan.positions) {
    const key = normalizeCode(planned.position);
    const scannedHere = scannedByPosition.get(key);

    if (scannedHere === undefined) {
      results.push({
        position: planned.position,
        status: 'notScanned',
        expected: planned.pallets,
        scanned: [],
        matched: [],
        missing: planned.pallets.map((pallet) => ({
          pallet,
          foundAt: scannedPalletAt.get(normalizeCode(pallet)),
        })),
        extra: [],
      });
      continue;
    }

    const scannedKeys = scannedKeysByPosition.get(key)!;
    const expectedKeys = new Set(planned.pallets.map(normalizeCode));

    const matched = planned.pallets.filter((p) =>
      scannedKeys.has(normalizeCode(p)),
    );
    const missing = planned.pallets
      .filter((p) => !scannedKeys.has(normalizeCode(p)))
      .map((pallet) => ({
        pallet,
        foundAt: scannedPalletAt.get(normalizeCode(pallet)),
      }));
    const extra = scannedHere
      .filter((c) => !expectedKeys.has(normalizeCode(c)))
      .map((pallet) => ({
        pallet,
        foundAt: expectedPalletAt.get(normalizeCode(pallet)),
      }));

    results.push({
      position: planned.position,
      status: missing.length === 0 && extra.length === 0 ? 'ok' : 'mismatch',
      expected: planned.pallets,
      scanned: scannedHere,
      matched,
      missing,
      extra,
    });
  }

  // Positions present in the scan but not in the plan, each reported once. A
  // Set rather than a search of `results`, which was quadratic when most of a
  // large scan is missing from the plan.
  const plannedKeys = new Set(
    plan.positions.map((p) => normalizeCode(p.position)),
  );
  const reportedKeys = new Set<string>();
  for (const group of scanned.positions) {
    const key = normalizeCode(group.position);
    if (plannedKeys.has(key) || reportedKeys.has(key)) continue;
    reportedKeys.add(key);

    const codes = scannedByPosition.get(key) ?? [];
    results.push({
      position: group.position,
      status: 'unexpected',
      expected: [],
      scanned: codes,
      matched: [],
      missing: [],
      extra: codes.map((pallet) => ({
        pallet,
        foundAt: expectedPalletAt.get(normalizeCode(pallet)),
      })),
    });
  }

  const counts = {
    expectedPallets: plan.totalPallets,
    scannedPallets:
      [...scannedByPosition.values()].reduce((sum, c) => sum + c.length, 0) +
      scanned.unassigned.length,
    matched: results.reduce((sum, r) => sum + r.matched.length, 0),
    missing: results.reduce((sum, r) => sum + r.missing.length, 0),
    extra: results.reduce((sum, r) => sum + r.extra.length, 0),
    positionsOk: results.filter((r) => r.status === 'ok').length,
    positionsTotal: results.length,
  };

  return {
    ok:
      counts.missing === 0 &&
      counts.extra === 0 &&
      scanned.unassigned.length === 0 &&
      results.every((r) => r.status === 'ok'),
    validatedAt: new Date().toISOString(),
    fileName: plan.fileName,
    positions: results,
    unassigned: scanned.unassigned,
    counts,
  };
}
