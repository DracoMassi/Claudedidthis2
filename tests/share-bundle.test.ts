import { describe, expect, it } from 'vitest';
import {
  decodeOfflineShareCode,
  decryptShareBundle,
  encodeOfflineShareCode,
  encryptShareBundle,
  parseShareInput,
  type ShareBundleItem,
} from '../src/lib/storage/shareBundle';

const SAMPLE_ITEMS: ShareBundleItem[] = [
  {
    kind: 'cours',
    name: 'Polynômes',
    content: '---\nmatiere: maths\nniveau: mpsi\nchapitre: Polynômes\n---\n\n# Polynômes\n\nSoit $P \\in \\mathbb{K}[X]$.',
  },
];

describe('shareBundle', () => {
  it('chiffre puis déchiffre un paquet AES-GCM 256 avec deflate-raw', async () => {
    const enc = await encryptShareBundle(SAMPLE_ITEMS);
    expect(enc.ciphertextB64.length).toBeGreaterThan(10);
    expect(enc.ivB64.length).toBeGreaterThanOrEqual(12);
    expect(enc.keyB64.length).toBeGreaterThanOrEqual(40);

    const dec = await decryptShareBundle(enc.ciphertextB64, enc.ivB64, enc.keyB64);
    expect(dec.v).toBe(1);
    expect(dec.items).toEqual(SAMPLE_ITEMS);
  });

  it('refuse le déchiffrement avec une mauvaise clé', async () => {
    const enc1 = await encryptShareBundle(SAMPLE_ITEMS);
    const enc2 = await encryptShareBundle(SAMPLE_ITEMS);
    await expect(decryptShareBundle(enc1.ciphertextB64, enc1.ivB64, enc2.keyB64)).rejects.toThrow();
  });

  it('encode puis décode un code compact hors-ligne SEQ1.', async () => {
    const code = await encodeOfflineShareCode(SAMPLE_ITEMS);
    expect(code.startsWith('SEQ1.')).toBe(true);
    const decoded = await decodeOfflineShareCode(code);
    expect(decoded.items).toEqual(SAMPLE_ITEMS);
  });

  it('parse les URL ?s=...#..., raccourcis id#key, et codes SEQ1.', () => {
    const urlRes = parseShareInput('https://app.example.com/?s=AbCdEfGh12345678#abcdefghijklmnopqrstuvwxyz0123456789ABCDEF');
    expect(urlRes).toEqual({
      kind: 'firestore',
      shareId: 'AbCdEfGh12345678',
      keyB64: 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEF',
    });

    const shortRes = parseShareInput('AbCdEfGh12345678#abcdefghijklmnopqrstuvwxyz0123456789ABCDEF');
    expect(shortRes).toEqual({
      kind: 'firestore',
      shareId: 'AbCdEfGh12345678',
      keyB64: 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEF',
    });

    const codeHashRes = parseShareInput('https://app.example.com/#code=SEQ1.abc123');
    expect(codeHashRes).toEqual({ kind: 'offline', code: 'SEQ1.abc123' });

    expect(parseShareInput('https://app.example.com/')).toBeNull();
    expect(parseShareInput('texte quelconque')).toBeNull();
  });
});
