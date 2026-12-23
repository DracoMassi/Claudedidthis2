/**
 * Calcul d'empreinte hexadécimale rapide et déterministe (SHA-256 via WebCrypto,
 * avec repli FNV-1a 64-bit si `crypto.subtle` est indisponible).
 */
function toHex(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

function fallbackHash(data: Uint8Array): string {
  let h1 = 0xdeadbeef ^ data.byteLength;
  let h2 = 0x41c6ce57 ^ data.byteLength;
  for (let i = 0; i < data.byteLength; i++) {
    const ch = data[i];
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}-${data.byteLength.toString(16)}`;
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
      const copy = new Uint8Array(data.byteLength);
      copy.set(data);
      const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
      return toHex(digest);
    }
  } catch { /* repli logiciel ci-dessous */ }
  return fallbackHash(data);
}

export async function sha256Text(text: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(text));
}
