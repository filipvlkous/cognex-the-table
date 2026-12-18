import { render, screen } from '@testing-library/react';
import ReceivedDataModal from '../ReceivedDataModal';
import useTcpStore from '../../../../useTcpStore';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, def?: string) => def ?? key,
  }),
}));

// The camera packet from production.
const packet =
  '{"totalCodesRead":5,"codes":[{"content":"A1-04-01-C","source":"1","center":{"x":4654,"y":2170}},{"content":"A1-04-00-C","source":"1","center":{"x":4631,"y":2619}},{"content":"SYNC-3","source":"3","center":{"x":2131,"y":1157}},{"content":"SYNC-2","source":"1","center":{"x":588,"y":1190}},{"content":"SYNC-1","source":"1","center":{"x":4669,"y":1261}}],"matchedSuffix":"C","image":{"name":"1","index":54,"creationTime":2495728}}';

describe('received data log', () => {
  beforeEach(() => {
    useTcpStore.setState({ messages: [], receivedLog: [] });
  });

  it('lists received packets as they arrived, newest first', async () => {
    const store = useTcpStore.getState();
    await store.addMessage('cam', 'received', packet);
    await store.addMessage('cam', 'received', '{"codes":[{"content":"SYN');

    render(<ReceivedDataModal onClose={() => {}} />);

    const raw = screen.getAllByText(/^\{/).map((el) => el.textContent);
    expect(raw).toEqual(['{"codes":[{"content":"SYN', packet]);
    expect(screen.getByText('Not valid JSON')).toBeTruthy();
    expect(screen.getByText('5 codes')).toBeTruthy();
  });

  it('keeps the last 50 packets, also after a scan reset', async () => {
    const store = useTcpStore.getState();
    for (let i = 0; i < 55; i++) {
      await store.addMessage('cam', 'received', `{"codes":[],"n":${i}}`);
    }
    store.resetState();

    const { receivedLog } = useTcpStore.getState();
    expect(receivedLog).toHaveLength(50);
    expect(receivedLog[0].data).toBe('{"codes":[],"n":5}');
    expect(receivedLog[49].data).toBe('{"codes":[],"n":54}');
  });
});
