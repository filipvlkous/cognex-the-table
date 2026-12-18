import { fireEvent, render, screen } from '@testing-library/react';
import ImagePanel from '../ImagePanel';
import useTcpStore from '../../../../useTcpStore';
import type { CodeEntry } from '../../../../utils/codeGroups';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, def?: string) => def ?? key,
  }),
}));

const code = (content: string, x: number): CodeEntry => ({
  content,
  source: '1',
  center: { x, y: 1000 },
  added: false,
});

// Positions 1000001..1000040, left to right, each owning one pallet PAL-n.
const sendPositions = (count: number) =>
  useTcpStore.getState().addMessage(
    'cam',
    'received',
    JSON.stringify({
      codes: Array.from({ length: count }, (_, i) => i + 1).flatMap((n) => [
        code(`PAL-${n}`, n * 1000),
        code(String(1000000 + n), n * 1000 + 500),
      ]),
    }),
  );

const renderPanel = () =>
  render(
    <ImagePanel
      handlePhotoCapture={() => {}}
      handleSendData={() => {}}
      loading={false}
      isCapturing={false}
    />,
  );

const search = (value: string) =>
  fireEvent.change(
    screen.getByPlaceholderText('Search position or pallet code'),
    {
      target: { value },
    },
  );

describe('ImagePanel', () => {
  beforeEach(async () => {
    localStorage.clear();
    useTcpStore.setState({ connections: [], messages: [], receivedLog: [] });
    useTcpStore.getState().setGroupingMode('position');
    await sendPositions(40);
  });

  it('lists only the last 30 positions', () => {
    renderPanel();
    expect(screen.getByText('40 groups · 80 codes')).toBeTruthy();
    expect(screen.queryByText('1000010')).toBeNull();
    expect(screen.getByText('1000011')).toBeTruthy();
    expect(screen.getByText('1000040')).toBeTruthy();
  });

  it('searches the whole scan by position or pallet code', () => {
    renderPanel();

    search('pal-5');
    expect(screen.getByText('1000005')).toBeTruthy();
    expect(screen.getByText('PAL-5')).toBeTruthy();
    expect(screen.queryByText('1000040')).toBeNull();

    search('1000003');
    expect(screen.getByText('1000003')).toBeTruthy();
    expect(screen.queryByText('1000005')).toBeNull();

    search('nothing');
    expect(screen.getByText('Nothing matches this search')).toBeTruthy();

    fireEvent.click(screen.getByTitle('Clear search'));
    expect(screen.getByText('1000040')).toBeTruthy();
  });

  it('exports the whole scan as CSV, not just the listed positions', async () => {
    const createObjectURL = jest.fn<string, [Blob]>(() => 'blob:scan');
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = jest.fn();
    const click = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    renderPanel();

    search('pal-5');
    fireEvent.click(screen.getByText('Export CSV'));

    const link = click.mock.instances[0] as unknown as HTMLAnchorElement;
    expect(link.download).toMatch(
      /^scan-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.csv$/,
    );
    const csv = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(createObjectURL.mock.calls[0][0]);
    });
    const rows = csv.trim().split('\n');
    expect(rows).toHaveLength(41);
    expect(rows[0]).toBe('position;pallet');
    expect(rows[1]).toBe('1000001;PAL-1');
    expect(rows[40]).toBe('1000040;PAL-40');
    click.mockRestore();
  });
});
