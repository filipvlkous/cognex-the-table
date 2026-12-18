// Marker pattern that identifies a positionCode. A code whose content matches
// this pattern is a position; other codes are assigned to a position by their
// horizontal location in the scanned image (see mergeCodeGroups). The pattern
// is set in Settings, so a deployment whose positions look different needs no
// code change; the grouping/merge logic below only asks isMarker().
export const DEFAULT_MARKER_PATTERN = '^[0-9]{7}$';

let markerPattern = DEFAULT_MARKER_PATTERN;
let markerRegex = new RegExp(markerPattern);

// Compiled without flags, so the pattern matches case-sensitively and has no
// lastIndex to carry between tests. Throws (SyntaxError) on a pattern that
// isn't valid regex, leaving the previous one in place.
export const setMarkerPattern = (pattern: string): void => {
  markerRegex = new RegExp(pattern);
  markerPattern = pattern;
};

export const getMarkerPattern = (): string => markerPattern;

export const isMarker = (content: string): boolean => markerRegex.test(content);

export type Corner = { x: number; y: number };

export type CodeEntry = {
  content: string;
  corners?: Corner[];
  // Center of the code in the scanned image; center.x drives position grouping.
  center?: { x: number; y: number };
  // Sensor that read this code, as a string ("2", "3", ...). x coordinates are
  // per-sensor and not comparable across sources, so grouping is done within a
  // single source (see mergeCodeGroups).
  source?: string;
  // 'sync' mode: the place codes of the photo this code was read in, which
  // name its column's rows (see mergeSyncCodes). Shared by the photo's codes.
  placeCodes?: string[];
  added: boolean;
};

const xOf = (code: CodeEntry | undefined): number | undefined =>
  typeof code?.center?.x === 'number' ? code.center.x : undefined;

const sourceOf = (code: CodeEntry | undefined): string =>
  String(code?.source ?? '').trim();

/**
 * Merge a new scan packet into the accumulated codes, grouping codes by their
 * horizontal position and accumulating the union of unique codes per
 * positionCode across packets.
 *
 * A code matching the marker pattern is a positionCode, positioned to the right of the
 * codes it owns. x coordinates are per-sensor and not comparable across sources,
 * so assignment depends on whether the code's own source read any marker:
 *   - Own source has marker(s): the code joins the nearest positionCode to its
 *     right (the marker minimizing marker.x - code.x for marker.x >= code.x).
 *     Having no marker to its right there is meaningful, so the code is left
 *     unassigned.
 *   - Own source has no marker: x can't be compared across sensors, so the code
 *     falls back to the nearest marker in the packet by absolute distance (any
 *     source, any side). This lets a group span overlapping sensors.
 * The same code may be seen by several sensors; when merging, an occurrence that
 * lands on a position wins over one left unassigned. A code that arrives in a
 * packet with no positionCode at all is left unassigned, and is never pulled
 * into a position seen in another packet.
 *
 * Existing assignments are preserved (codes are not re-grouped against newly
 * arrived markers), previously received codes are never overwritten, and
 * duplicates (same content, first occurrence wins) are dropped. Positions are
 * emitted left-to-right; unassigned codes are emitted first so the renderer
 * keeps them in their own "no position" bucket.
 */
export type ScanGroups = {
  positions: { position: string; codes: string[] }[];
  // Codes received without a positionCode to attach to.
  unassigned: string[];
};

/**
 * Read the flat merged code list back into positions and their codes, using the
 * same convention mergeCodeGroups writes: [unassigned..., marker, items...,
 * marker, items...]. Used by the import-plan validation so it sees exactly the
 * grouping the panel renders.
 */
export function groupScannedCodes(codes: { content: string }[]): ScanGroups {
  const positions: { position: string; codes: string[] }[] = [];
  const unassigned: string[] = [];
  let current: { position: string; codes: string[] } | null = null;

  for (const code of codes) {
    const content = String(code?.content ?? '').trim();
    if (!content) continue;

    if (isMarker(content)) {
      current = { position: content, codes: [] };
      positions.push(current);
    } else if (current) {
      current.codes.push(content);
    } else {
      unassigned.push(content);
    }
  }

  return { positions, unassigned };
}

// Derived grouping state for an accumulated code list.
//
// Rebuilding this from the flat array on every packet costs O(n) per packet,
// which is quadratic over a scan of thousands of pallets. Instead the state that
// produced a result array is kept and extended in place. The flat array stays
// the source of truth: any array we have no state for (a fresh scan, a list
// built elsewhere) is simply replayed, so a cache miss is slower but never wrong.
type MergeState = {
  markers: Map<string, CodeEntry>;
  groups: Map<string, CodeEntry[]>; // marker content -> its codes, sorted by x
  ungrouped: CodeEntry[]; // sorted by x
  sortedMarkers: CodeEntry[]; // sorted by x
  seen: Set<string>; // global dedup; first occurrence wins
};

const stateCache = new WeakMap<CodeEntry[], MergeState>();

const xValue = (code: CodeEntry | undefined): number => xOf(code) ?? Infinity;

const byX = (a: CodeEntry, b: CodeEntry) => xValue(a) - xValue(b);

// Insert into an x-sorted array, after any entry with the same x - what a stable
// sort of [...existing, ...new] would produce, without re-sorting the whole array.
const insertByX = (arr: CodeEntry[], code: CodeEntry): void => {
  const x = xValue(code);
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (xValue(arr[mid]) <= x) lo = mid + 1;
    else hi = mid;
  }
  arr.splice(lo, 0, code);
};

// Replay a flat list back into grouping state, using the order it encodes:
// [unassigned..., marker, items..., marker, items...]. Appends and sorts once
// rather than inserting, so replaying a long list stays O(n log n).
const stateFromFlat = (existing: CodeEntry[]): MergeState => {
  const state: MergeState = {
    markers: new Map(),
    groups: new Map(),
    ungrouped: [],
    sortedMarkers: [],
    seen: new Set(),
  };
  const markerOrder: string[] = [];
  let current: string | null = null;

  for (const code of existing) {
    const content = String(code?.content ?? '').trim();
    if (!content) continue;

    if (isMarker(content)) {
      if (!state.markers.has(content) && xOf(code) !== undefined) {
        state.markers.set(content, code);
        state.groups.set(content, []);
        markerOrder.push(content);
      }
      current = state.markers.has(content) ? content : current;
    } else if (!state.seen.has(content)) {
      state.seen.add(content);
      (current ? state.groups.get(current)! : state.ungrouped).push(code);
    }
  }

  state.sortedMarkers = markerOrder.map((c) => state.markers.get(c)!).sort(byX);
  state.groups.forEach((group) => group.sort(byX));
  state.ungrouped.sort(byX);
  return state;
};

const registerMarker = (state: MergeState, code: CodeEntry): void => {
  const content = String(code?.content ?? '').trim();
  if (!content || state.markers.has(content) || xOf(code) === undefined) return;
  state.markers.set(content, code);
  state.groups.set(content, []);
  insertByX(state.sortedMarkers, code);
};

const addItem = (
  state: MergeState,
  code: CodeEntry,
  markerKey: string | null,
): void => {
  const content = String(code?.content ?? '').trim();
  if (!content || state.seen.has(content)) return;
  state.seen.add(content);
  insertByX(markerKey ? state.groups.get(markerKey)! : state.ungrouped, code);
};

// Assign one packet against the markers *in that packet* and fold it into state.
const applyIncoming = (state: MergeState, incoming: CodeEntry[]): void => {
  const packetMarkers = incoming.filter(
    (c) => isMarker(String(c?.content ?? '').trim()) && xOf(c) !== undefined,
  );
  packetMarkers.forEach((marker) => registerMarker(state, marker));

  // Markers grouped by source for the nearest-right lookup.
  const markersBySource = new Map<string, CodeEntry[]>();
  for (const m of packetMarkers) {
    const s = sourceOf(m);
    if (!markersBySource.has(s)) markersBySource.set(s, []);
    markersBySource.get(s)!.push(m);
  }

  // Assign a code to a marker. Two cases:
  //  - The code's own source read marker(s): the marker sits to the right of the
  //    codes it owns, so the code joins the nearest marker whose x >= the code's
  //    x. A code with no marker to its right in its source stays unassigned.
  //  - The code's own source read no marker: x can't be compared across sensors
  //    (no known coordinate relation), so fall back to the nearest marker in the
  //    packet by absolute distance (any source, any side). This lets a group
  //    span overlapping sensors.
  const nearestInPacket = (code: CodeEntry): string | null => {
    const x = xOf(code);
    if (x === undefined) return null;

    const sameSource = markersBySource.get(sourceOf(code));
    let key: string | null = null;
    let best = Infinity;

    if (sameSource && sameSource.length > 0) {
      for (const m of sameSource) {
        const mx = xOf(m) as number;
        if (mx < x) continue;
        const dist = mx - x;
        if (dist < best) {
          best = dist;
          key = m.content.trim();
        }
      }
      return key;
    }

    for (const m of packetMarkers) {
      const dist = Math.abs((xOf(m) as number) - x);
      if (dist < best) {
        best = dist;
        key = m.content.trim();
      }
    }
    return key;
  };

  // The same code can arrive from several sources; resolve each occurrence and
  // keep the one that lands on a position over one left unassigned. Codes
  // already present from existing entries are not re-grouped.
  const incomingAssignments = new Map<
    string,
    { code: CodeEntry; markerKey: string | null }
  >();
  for (const code of incoming) {
    const content = String(code?.content ?? '').trim();
    if (!content || isMarker(content) || state.seen.has(content)) {
      continue;
    }
    const markerKey = nearestInPacket(code);
    const prev = incomingAssignments.get(content);
    if (!prev || (prev.markerKey === null && markerKey !== null)) {
      incomingAssignments.set(content, { code, markerKey });
    }
  }
  for (const { code, markerKey } of incomingAssignments.values()) {
    addItem(state, code, markerKey);
  }
};

export function mergeCodeGroups(
  existing: CodeEntry[],
  incoming: CodeEntry[],
): CodeEntry[] {
  const cached = stateCache.get(existing);
  // The state is about to be extended in place, so it stops describing
  // `existing`. Dropping the entry makes a second merge from the same array fall
  // back to replaying it, rather than reading state that has moved on.
  if (cached) stateCache.delete(existing);
  const state = cached ?? stateFromFlat(existing);

  applyIncoming(state, incoming);

  // Flatten back to [unassigned..., marker, items...]. Pushed one at a time:
  // spreading a scan of thousands of codes into push() overflows the stack.
  const result: CodeEntry[] = [];
  // Unassigned first so the renderer buckets them as "no position".
  for (let i = 0; i < state.ungrouped.length; i++)
    result.push(state.ungrouped[i]);
  for (let i = 0; i < state.sortedMarkers.length; i++) {
    const marker = state.sortedMarkers[i];
    result.push(marker);
    const group = state.groups.get(String(marker.content).trim())!;
    for (let j = 0; j < group.length; j++) result.push(group[j]);
  }

  stateCache.set(result, state);
  return result;
}

// How codes are grouped, chosen in Settings:
//   - 'position': a code matching the marker pattern owns the codes to its left
//     (mergeCodeGroups / groupScannedCodes).
//   - 'sync': SYNC-n codes split the scan into rows (mergeSyncCodes /
//     groupSyncRows).
export type GroupingMode = 'position' | 'sync';

export const groupCodes = (
  codes: CodeEntry[],
  mode: GroupingMode,
): ScanGroups =>
  mode === 'sync' ? groupSyncRows(codes) : groupScannedCodes(codes);

// Row boundary codes for the 'sync' mode: SYNC-1, SYNC-2, ...
export const SYNC_REGEX = /^SYNC-(\d+)$/i;

// A place code for the 'sync' mode, e.g. A1-04-01-C, set in Settings. A photo's
// place codes name its column's rows (see groupSyncRows). A row's number sits
// in the rowLength characters from rowStart (counted from 1), counting from
// firstRowNumber for row 0: A1-04-00-C and FL069C00439 are row 0 with 0. The
// pattern is matched case-insensitively.
export type PlaceCodeSettings = {
  pattern: string;
  rowStart: number;
  rowLength: number;
  firstRowNumber: number;
};

export const DEFAULT_PLACE_CODE: PlaceCodeSettings = {
  pattern: '^[A-Z]\\d+-\\d{2}-\\d{2}-[A-Z]$',
  rowStart: 7,
  rowLength: 2,
  firstRowNumber: 0,
};

let placeCodeSettings = DEFAULT_PLACE_CODE;
let placeCodeRegex = new RegExp(DEFAULT_PLACE_CODE.pattern, 'i');

const isWholeNumber = (n: number, min: number): boolean =>
  Number.isInteger(n) && n >= min;

// Throws on a pattern that isn't valid regex, or a row position that isn't a
// whole number from 1 or a row 0 number from 0, leaving the previous settings
// in place.
export const setPlaceCode = (settings: PlaceCodeSettings): void => {
  const regex = new RegExp(settings.pattern, 'i');
  if (
    !isWholeNumber(settings.rowStart, 1) ||
    !isWholeNumber(settings.rowLength, 1)
  ) {
    throw new Error('Row start and length must be whole numbers from 1');
  }
  if (!isWholeNumber(settings.firstRowNumber, 0)) {
    throw new Error('The number for row 0 must be a whole number from 0');
  }
  placeCodeRegex = regex;
  placeCodeSettings = settings;
};

export const isPlaceCode = (content: string): boolean =>
  placeCodeRegex.test(content);

// Pattern a pallet code must match to be kept, set in Settings. Empty keeps
// every code. Compiled like the marker pattern; throws on invalid regex,
// leaving the previous one in place.
let palletRegex: RegExp | null = null;

export const setPalletPattern = (pattern: string): void => {
  palletRegex = pattern ? new RegExp(pattern) : null;
};

/**
 * Drop the pallet codes that don't match the pallet pattern, so they are never
 * saved to the scan. Codes the scan is structured by are always kept: position
 * codes in 'position' mode, SYNC and place codes in 'sync' mode.
 */
export const keepPalletCodes = <T extends { content: string }>(
  codes: T[],
  mode: GroupingMode,
): T[] => {
  const regex = palletRegex;
  if (!regex) return codes;
  return codes.filter((code) => {
    const content = String(code?.content ?? '').trim();
    const structural =
      mode === 'sync'
        ? SYNC_REGEX.test(content) || isPlaceCode(content)
        : isMarker(content);
    return structural || regex.test(content);
  });
};

type Place = { source: number; x: number };

// A code's place along the rows: sources in numeric order (1 is the lowest),
// then descending x within a source - the order a SYNC packet reads in, e.g.
// SYNC-1 (source 1, x 4820) < SYNC-2 (source 1, x 403) < SYNC-3 (source 3,
// x 403). A code without a numeric source or an x has no place.
const placeOf = (code: CodeEntry | undefined): Place | undefined => {
  const source = sourceOf(code);
  const sourceNumber = Number(source);
  const x = xOf(code);
  if (source === '' || !Number.isFinite(sourceNumber) || x === undefined) {
    return undefined;
  }
  return { source: sourceNumber, x };
};

// Negative when a comes before b along the rows.
const comparePlace = (a: Place, b: Place): number =>
  a.source - b.source || b.x - a.x;

// A SYNC-1 reading that can bound a row. The scan starts with it: until SYNC-1
// is read, mergeSyncCodes ignores every code but the SYNC codes.
const isSync1 = (code: CodeEntry | undefined): boolean => {
  const match = SYNC_REGEX.exec(String(code?.content ?? '').trim());
  return !!match && Number(match[1]) === 1 && placeOf(code) !== undefined;
};

export const hasSync1 = (codes: CodeEntry[]): boolean => codes.some(isSync1);

// The n of each SYNC-n in the scan that can bound a row, ascending.
export const syncNumbers = (codes: CodeEntry[]): number[] => {
  const numbers = new Set<number>();
  for (const code of codes) {
    const match = SYNC_REGEX.exec(String(code?.content ?? '').trim());
    if (match && placeOf(code)) numbers.add(Number(match[1]));
  }
  return [...numbers].sort((a, b) => a - b);
};

/**
 * Group a 'sync' mode scan into rows. SYNC-n opens row n, which runs up to the
 * next SYNC along the rows (see placeOf), across sources: with SYNC-2 on source
 * 1 and SYNC-3 on source 3, row 2 also holds everything source 2 read. Codes
 * before the first SYNC are row 0, and codes past the last SYNC are in its row.
 * A code is unassigned only when it has no place or no SYNC has been read.
 *
 * Grouping happens when read rather than on arrival, so a re-read SYNC regroups
 * the scan. A
 * code read by several sources is listed once; an occurrence that lands in a
 * row wins over one left unassigned. Only rows with codes are listed, so a row
 * the plan leaves empty doesn't read as an unexpected position.
 *
 * Each photo (packet) is one column, named by its place codes (isPlaceCode,
 * kept on each code by mergeSyncCodes): a code in row 2 is at the photo's place
 * code carrying row 2's number, as read, e.g. FL069A20706. When the photo
 * didn't read it, the number is written into the photo's first place code,
 * every other character as read: row 2 of the photo with A1-05-01-C is
 * A1-05-02-C. Place codes name positions rather than sit in them. Codes from
 * a photo without a place code keep the row number.
 */
export function groupSyncRows(codes: CodeEntry[]): ScanGroups {
  // One pass splits the scan into SYNC readings (the latest of each SYNC-n
  // wins) and the codes to place. This runs on every packet over the whole
  // scan, so a code's place is only read for SYNC codes.
  const syncs = new Map<number, Place>();
  const toPlace: { content: string; code: CodeEntry }[] = [];
  for (const code of codes) {
    const content = String(code?.content ?? '').trim();
    if (!content) continue;
    const sync = SYNC_REGEX.exec(content);
    if (sync) {
      const place = placeOf(code);
      if (place) syncs.set(Number(sync[1]), place);
    } else if (!isPlaceCode(content)) {
      toPlace.push({ content, code });
    }
  }
  // In order along the rows.
  const bounds = [...syncs.entries()].sort((a, b) => comparePlace(a[1], b[1]));

  // The number of the last SYNC at or before the place; 0 before the first.
  const rowOf = (place: Place | undefined): number => {
    if (!place || bounds.length === 0) return -1;
    let row = 0;
    for (const [n, bound] of bounds) {
      if (comparePlace(bound, place) > 0) break;
      row = n;
    }
    return row;
  };

  // A row's position in a photo: the photo's place code carrying the row's
  // number (counted from firstRowNumber, padded to rowLength), as read. Without
  // one, the photo's first place code with the number written over its row
  // characters, or the row number when the photo had no place code. Built once
  // per photo and row, not once per code: the photo's codes share one
  // placeCodes array, which keys the cache.
  const { rowStart, rowLength, firstRowNumber } = placeCodeSettings;
  const namesByPhoto = new Map<string[] | undefined, string[]>();
  const rowPosition = (row: number, placeCodes?: string[]): string => {
    let names = namesByPhoto.get(placeCodes);
    if (!names) {
      names = [];
      namesByPhoto.set(placeCodes, names);
    }
    if (names[row] === undefined) {
      const number = String(row + firstRowNumber).padStart(rowLength, '0');
      const own = placeCodes?.find(
        (placeCode) =>
          placeCode.slice(rowStart - 1, rowStart - 1 + rowLength) === number,
      );
      const first = placeCodes?.[0];
      if (own) {
        names[row] = own;
      } else if (first) {
        names[row] =
          first.slice(0, rowStart - 1) +
          number +
          first.slice(rowStart - 1 + rowLength);
      } else {
        names[row] = String(row);
      }
    }
    return names[row];
  };

  // content -> position, null while unassigned. The Map keeps first-seen order.
  const positionByContent = new Map<string, string | null>();
  for (const { content, code } of toPlace) {
    const prev = positionByContent.get(content);
    // Already placed: the first occurrence that landed wins.
    if (prev !== undefined && prev !== null) continue;
    const row = rowOf(placeOf(code));
    const position = row === -1 ? null : rowPosition(row, code?.placeCodes);
    if (prev === undefined || position !== null) {
      positionByContent.set(content, position);
    }
  }

  const byPosition = new Map<string, string[]>();
  const unassigned: string[] = [];
  positionByContent.forEach((position, content) => {
    if (position === null) {
      unassigned.push(content);
    } else {
      if (!byPosition.has(position)) byPosition.set(position, []);
      byPosition.get(position)!.push(content);
    }
  });

  // Column, then row: A1-04-00-C, A1-04-01-C, A1-05-00-C. One collator for the
  // whole sort - localeCompare with options builds one per comparison, which
  // took most of the time on a large scan.
  const collator = new Intl.Collator(undefined, { numeric: true });
  const positions = [...byPosition.entries()]
    .sort(([a], [b]) => collator.compare(a, b))
    .map(([position, positionCodes]) => ({ position, codes: positionCodes }));
  return { positions, unassigned };
}

// Dedup index (key -> index) of a 'sync' scan array, kept for the array a merge
// returns so the next packet extends it instead of re-keying every code of a
// large scan. As with stateCache, an array we have no index for is re-keyed.
const syncIndexCache = new WeakMap<CodeEntry[], Map<string, number>>();

/**
 * Merge a photo (packet) into a 'sync' mode scan. Rows are worked out when read
 * (groupSyncRows); this tags each code with the photo's place codes, which name
 * its column's rows, and drops repeats, since the camera is re-triggered and would
 * otherwise re-add every code on every packet. Keeps the latest placed reading
 * of each SYNC-n, and the first reading of each code per source - another
 * source's reading may be the one that lands in a row - unless only a later
 * reading came from a photo with a place code.
 *
 * The scan starts with SYNC-1: until it has been read, only SYNC codes are
 * kept and every other code is dropped. The photo that reads SYNC-1 is kept
 * whole.
 */
export function mergeSyncCodes(
  existing: CodeEntry[],
  incoming: CodeEntry[],
): CodeEntry[] {
  const keyOf = (code: CodeEntry): string => {
    const content = String(code?.content ?? '').trim();
    const match = SYNC_REGEX.exec(content);
    return match
      ? `sync:${Number(match[1])}`
      : `code:${sourceOf(code)}:${content}`;
  };

  // One photo is one column; its place codes name its rows.
  const placeCodes = incoming
    .map((code) => String(code?.content ?? '').trim())
    .filter(isPlaceCode);

  const result = existing.slice();
  // The index is extended for `result` below, so it stops describing
  // `existing`; dropping it makes a second merge from `existing` re-key it.
  const cached = syncIndexCache.get(existing);
  if (cached) syncIndexCache.delete(existing);
  const indexByKey = cached ?? new Map<string, number>();
  if (!cached) result.forEach((code, i) => indexByKey.set(keyOf(code), i));
  // Only a placed SYNC-1 is kept, so its key means SYNC-1 has been read.
  const synced = indexByKey.has('sync:1') || hasSync1(incoming);

  for (const read of incoming) {
    if (!String(read?.content ?? '').trim()) continue;
    const code = placeCodes.length ? { ...read, placeCodes } : read;
    const key = keyOf(code);
    const isSync = key.startsWith('sync:');
    // A SYNC code without a place can't bound a row.
    if (isSync && !placeOf(code)) continue;
    if (!isSync && !synced) continue;

    const at = indexByKey.get(key);
    if (at === undefined) {
      indexByKey.set(key, result.length);
      result.push(code);
    } else if (isSync || (!result[at].placeCodes && code.placeCodes)) {
      result[at] = code;
    }
  }

  syncIndexCache.set(result, indexByKey);
  return result;
}
