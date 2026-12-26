// Content fingerprint of one page variant. Zero dependencies: runs in browsers, Node 22+ and the Claude Code pack.
// Owner: engine builder. The canonical form below is a CONTRACT (ARCHITECTURE.md): the SQL side computes the same
// string and hash, so any change needs the architect and the server builder, and a new template version.
//
// Canonical input: these 10 values joined with "\n", in this order:
//   template id, template version, productName, headline, subhead, benefits[0], benefits[1], benefits[2], audience, price
// Fields never contain newlines (the template schema forbids control characters), and price is "" when there is none.
// SQL equivalent:
//   encode(sha256(convert_to(concat_ws(E'\n', id, version::text, product_name, headline, subhead, b1, b2, b3, audience,
//          coalesce(price, '')), 'UTF8')), 'hex')

/**
 * @param {{ id: string, version: number }} template
 * @param {{ productName: string, headline: string, subhead: string, benefits: string[], audience: string, price: string }} copy
 * @returns {string}
 */
export function fingerprintInput(template, copy) {
  if (copy.benefits.length !== 3) throw new Error('fingerprint: exactly 3 benefits');
  return [
    template.id,
    String(template.version),
    copy.productName,
    copy.headline,
    copy.subhead,
    ...copy.benefits,
    copy.audience,
    copy.price ?? '',
  ].join('\n');
}

/**
 * Lowercase hex sha256 of the canonical input (64 characters). People see the first 8 (shortFingerprint).
 * @param {{ id: string, version: number }} template
 * @param {Parameters<typeof fingerprintInput>[1]} copy
 * @returns {Promise<string>}
 */
export async function fingerprint(template, copy) {
  const bytes = new TextEncoder().encode(fingerprintInput(template, copy));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** @param {string} fp */
export const shortFingerprint = (fp) => fp.slice(0, 8);
