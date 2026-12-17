const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Western digits, so Arabic keyboards don't block the amount field. */
export function normalizeDigits(value: string): string {
  let out = '';
  for (const ch of String(value ?? '')) {
    const arabic = ARABIC_DIGITS.indexOf(ch);
    if (arabic >= 0) {
      out += String(arabic);
      continue;
    }
    const persian = PERSIAN_DIGITS.indexOf(ch);
    if (persian >= 0) {
      out += String(persian);
      continue;
    }
    out += ch;
  }
  return out;
}

export function parseAmount(value: string): number | null {
  let raw = normalizeDigits(value).trim();
  if (!raw) {
    return null;
  }

  raw = raw.replace(/\s+/g, '').replace(/٫/g, '.').replace(/٬/g, '').replace(/،/g, '.');

  if (raw.includes(',') && raw.includes('.')) {
    raw = raw.replace(/,/g, '');
  } else {
    raw = raw.replace(/,/g, '.');
  }

  if (!/^\d+(\.\d+)?$/.test(raw)) {
    return null;
  }

  const amount = Number(raw);
  return Number.isFinite(amount) ? amount : null;
}
