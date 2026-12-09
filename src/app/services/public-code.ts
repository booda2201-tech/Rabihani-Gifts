/** Build resolve candidates from a raw QR / typed value without mangling simple codes. */
export function buildPublicCodeCandidates(rawInput: string, parsedPreferred?: string | null): string[] {
  const raw = String(rawInput || '')
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();

  const values = [
    raw,
    parsedPreferred?.trim(),
    compactCode(raw),
    compactCode(parsedPreferred || ''),
    raw.toUpperCase(),
    compactCode(raw).toUpperCase()
  ];

  const seen = new Set<string>();
  const result: string[] = [];
  values.forEach((value) => {
    const code = (value || '').trim();
    if (!code || seen.has(code)) {
      return;
    }
    // Skip huge accidental payloads as primary-like noise except the original raw.
    if (code !== raw && code.length > 256) {
      return;
    }
    seen.add(code);
    result.push(code);
  });
  return result;
}

function compactCode(value: string): string {
  return String(value || '').replace(/\s+/g, '');
}
