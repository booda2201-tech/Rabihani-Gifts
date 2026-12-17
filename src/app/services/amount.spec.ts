import { parseAmount } from './amount';

describe('parseAmount', () => {
  it('reads western and arabic digits', () => {
    expect(parseAmount('150.50')).toBe(150.5);
    expect(parseAmount('١٥٠٫٥٠')).toBe(150.5);
    expect(parseAmount('۱۵۰')).toBe(150);
    expect(parseAmount('1,500.25')).toBe(1500.25);
    expect(parseAmount('1500,50')).toBe(1500.5);
  });

  it('rejects empty or invalid amounts', () => {
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('0')).toBe(0);
  });
});