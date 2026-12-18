import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Settings from '../settings';
import useTcpStore from '../../../useTcpStore';
import {
  DEFAULT_MARKER_PATTERN,
  DEFAULT_PLACE_CODE,
} from '../../../utils/codeGroups';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, def?: string) => def ?? key,
  }),
}));
jest.mock('../../../components/ConnectionManagerView', () => () => null);

const open = () =>
  render(
    <MemoryRouter initialEntries={['/settings']}>
      <Routes>
        <Route path="/" element={<p>home</p>} />
        <Route path="/settings" element={<Settings />} />
      </Routes>
    </MemoryRouter>,
  );

const palletField = () =>
  screen.getByPlaceholderText('Empty: keep every code') as HTMLInputElement;
const markerField = () =>
  screen.getByPlaceholderText(DEFAULT_MARKER_PATTERN) as HTMLInputElement;
const back = () => fireEvent.click(screen.getByText(/Back/));

describe('Settings', () => {
  beforeEach(() => {
    localStorage.clear();
    useTcpStore.setState({ groupingMode: 'position' });
    useTcpStore.getState().setPalletPattern('');
    useTcpStore.getState().setMarkerPattern(DEFAULT_MARKER_PATTERN);
    useTcpStore.getState().setPlaceCode(DEFAULT_PLACE_CODE);
  });

  it('saves typed place code settings when leaving in sync mode', () => {
    useTcpStore.setState({ groupingMode: 'sync' });
    open();
    const type = (field: HTMLElement, value: string) =>
      fireEvent.change(field, { target: { value } });
    type(
      screen.getByPlaceholderText(DEFAULT_PLACE_CODE.pattern),
      '^FL\\d{3}([AC])\\d{5}$',
    );
    type(screen.getByLabelText('Row starts at character'), '7');
    type(screen.getByLabelText('Row length'), '1');
    type(screen.getByLabelText('Number for row 0'), '1');
    back();

    expect(screen.getByText('home')).toBeTruthy();
    expect(useTcpStore.getState().placeCode).toEqual({
      pattern: '^FL\\d{3}([AC])\\d{5}$',
      rowStart: 7,
      rowLength: 1,
      firstRowNumber: 1,
    });
  });

  it('saves typed patterns when leaving without Apply', () => {
    open();
    fireEvent.change(palletField(), { target: { value: '^B[0-9]{9}$' } });
    fireEvent.change(markerField(), { target: { value: '^POS-[0-9]+$' } });
    back();

    expect(screen.getByText('home')).toBeTruthy();
    expect(useTcpStore.getState().palletPattern).toBe('^B[0-9]{9}$');
    expect(useTcpStore.getState().markerPattern).toBe('^POS-[0-9]+$');
  });

  it('shows the saved pattern when opened again', () => {
    open().unmount();
    useTcpStore.getState().setPalletPattern('^B[0-9]{9}$');
    open();
    expect(palletField().value).toBe('^B[0-9]{9}$');
  });

  it('stays open with the error when a typed pattern is invalid', () => {
    open();
    fireEvent.change(palletField(), { target: { value: '^B[0-9{9}$' } });
    back();

    expect(screen.queryByText('home')).toBeNull();
    expect(screen.getByText(/Invalid regex/)).toBeTruthy();
    expect(useTcpStore.getState().palletPattern).toBe('');
  });
});
