import { fireEvent, render, screen } from '@testing-library/react';
import ValidationResultModal from '../ValidationResultModal';
import type { ValidationResult } from '../../../../utils/importPlan';

// Resolve t(key, default, vars) against the inline defaults the modal passes.
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, def?: any, opts?: any) => {
      let out = typeof def === 'string' ? def : key;
      const vars = def && typeof def === 'object' ? def : opts;
      if (vars) {
        Object.entries(vars).forEach(([k, v]) => {
          out = out.replace(new RegExp(`{{${k}}}`, 'g'), String(v));
        });
      }
      return out;
    },
  }),
}));

const TOTAL = 850;

const makeResult = (): ValidationResult => ({
  ok: false,
  validatedAt: new Date().toISOString(),
  fileName: 'big.csv',
  positions: Array.from({ length: TOTAL }, (_, i) => ({
    position: `POS-${i}`,
    status: i % 3 === 0 ? ('mismatch' as const) : ('ok' as const),
    expected: [`PAL-${i}-a`],
    scanned: [`PAL-${i}-a`],
    matched: [`PAL-${i}-a`],
    missing: i % 3 === 0 ? [{ pallet: `PAL-${i}-a` }] : [],
    extra: [],
  })),
  unassigned: Array.from({ length: 700 }, (_, i) => `LOOSE-${i}`),
  counts: {
    expectedPallets: TOTAL, scannedPallets: TOTAL, matched: TOTAL,
    missing: 0, extra: 0, positionsOk: 500, positionsTotal: TOTAL,
  },
});

const rows = () => screen.getAllByText(/^POS-\d+$/).length;
const looseRows = () => screen.getAllByText(/^LOOSE-\d+$/).length;

describe('ValidationResultModal paging and search', () => {
  it('renders only one page of positions instead of all of them', () => {
    render(<ValidationResultModal result={makeResult()} onClose={() => {}} />);
    expect(rows()).toBe(100);
    expect(screen.getByText('Page 1 of 9')).toBeTruthy();
    expect(screen.getByText('showing 1-100 of 850')).toBeTruthy();
  });

  it('caps the unassigned list at the page size', () => {
    render(<ValidationResultModal result={makeResult()} onClose={() => {}} />);
    expect(looseRows()).toBe(100);
    expect(screen.getByText('+600 more')).toBeTruthy();
  });

  it('pages forward and back', () => {
    const { container } = render(
      <ValidationResultModal result={makeResult()} onClose={() => {}} />,
    );
    const [prev, next] = Array.from(container.querySelectorAll('button')).filter(
      (b) => b.className.includes('rounded-md border'),
    );
    expect((prev as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(next);
    expect(screen.getByText('Page 2 of 9')).toBeTruthy();
    expect(screen.getByText('showing 101-200 of 850')).toBeTruthy();
    expect(rows()).toBe(100);

    fireEvent.click(prev);
    expect(screen.getByText('Page 1 of 9')).toBeTruthy();
  });

  it('changes page size to 200 and 500', () => {
    const { container } = render(
      <ValidationResultModal result={makeResult()} onClose={() => {}} />,
    );
    const select = container.querySelector('select')!;

    fireEvent.change(select, { target: { value: '200' } });
    expect(rows()).toBe(200);
    expect(screen.getByText('Page 1 of 5')).toBeTruthy();

    fireEvent.change(select, { target: { value: '500' } });
    expect(rows()).toBe(500);
    expect(screen.getByText('Page 1 of 2')).toBeTruthy();
  });

  it('filters by position code and by pallet code, resetting to page 1', () => {
    const { container } = render(
      <ValidationResultModal result={makeResult()} onClose={() => {}} />,
    );
    const next = Array.from(container.querySelectorAll('button')).filter((b) =>
      b.className.includes('rounded-md border'),
    )[1];
    fireEvent.click(next);
    expect(screen.getByText('Page 2 of 9')).toBeTruthy();

    const input = container.querySelector('input')!;
    // Unique position code.
    fireEvent.change(input, { target: { value: 'POS-417' } });
    expect(screen.getByText('Page 1 of 1')).toBeTruthy();
    expect(rows()).toBe(1);
    expect(screen.getByText('POS-417')).toBeTruthy();

    // A pallet code finds the position holding it.
    fireEvent.change(input, { target: { value: 'pal-222-a' } });
    expect(rows()).toBe(1);
    expect(screen.getByText('POS-222')).toBeTruthy();
  });

  it('shows an empty state when nothing matches', () => {
    const { container } = render(
      <ValidationResultModal result={makeResult()} onClose={() => {}} />,
    );
    fireEvent.change(container.querySelector('input')!, {
      target: { value: 'zzzz-no-such-code' },
    });
    expect(screen.getByText('Nothing matches this search')).toBeTruthy();
    expect(screen.queryAllByText(/^POS-\d+$/).length).toBe(0);
  });
});
