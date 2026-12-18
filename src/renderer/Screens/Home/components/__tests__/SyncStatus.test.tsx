import { render, screen } from '@testing-library/react';
import SyncStatus from '../SyncStatus';
import useTcpStore from '../../../../useTcpStore';
import type { CodeEntry } from '../../../../utils/codeGroups';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, def?: string) => def ?? key,
  }),
}));

const code = (content: string, source = '1', x = 1000): CodeEntry => ({
  content,
  source,
  center: { x, y: 1000 },
  added: false,
});

const send = (codes: CodeEntry[]) =>
  useTcpStore
    .getState()
    .addMessage('cam', 'received', JSON.stringify({ codes }));

// Each SYNC tile, as "SYNC-n: Loaded" or "SYNC-n: Missing".
const chips = () =>
  screen
    .getAllByTitle(/^(Loaded|Missing)$/)
    .map(
      (el) =>
        `${el.textContent?.replace('SYNC', 'SYNC-')}: ${el.getAttribute('title')}`,
    );

describe('SYNC codes status', () => {
  beforeEach(() => {
    localStorage.clear();
    useTcpStore.setState({ connections: [], messages: [], receivedLog: [] });
    useTcpStore.getState().setGroupingMode('sync');
  });

  it('shows SYNC-1 missing before any SYNC is read', () => {
    render(<SyncStatus />);
    expect(chips()).toEqual(['SYNC-1: Missing']);
    expect(screen.getByText('Scan SYNC-1 first')).toBeTruthy();
  });

  it('shows the SYNC codes read, and the ones missing below the highest', async () => {
    await send([code('SYNC-3', '3', 2131), code('SYNC-2', '1', 588)]);
    const { rerender } = render(<SyncStatus />);
    expect(chips()).toEqual([
      'SYNC-1: Missing',
      'SYNC-2: Loaded',
      'SYNC-3: Loaded',
    ]);

    await send([code('SYNC-1', '1', 4669)]);
    rerender(<SyncStatus />);
    expect(chips()).toEqual([
      'SYNC-1: Loaded',
      'SYNC-2: Loaded',
      'SYNC-3: Loaded',
    ]);
    expect(screen.queryByText('Scan SYNC-1 first')).toBeNull();
  });

  it('is hidden in position mode', () => {
    useTcpStore.getState().setGroupingMode('position');
    render(<SyncStatus />);
    expect(screen.queryByText('SYNC codes')).toBeNull();
  });
});
