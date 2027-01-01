// Liaison ordinateur -> téléphone par une suite de QR codes (aucun réseau).
// Les données sont compressées puis découpées en blocs. Après un premier passage, chaque QR porte un mélange de blocs :
// n'importe quelles images lues, dans n'importe quel ordre, suffisent à tout reconstituer.
(function (racine) {
  const PRODUIT = 'A';
  const Z = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:', V = {}; for (let i = 0; i < 45; i++) V[Z[i]] = i;
  function versTexte(o) { let s = ''; for (let i = 0; i < o.length; i += 2) { if (i + 1 < o.length) { const n = o[i] * 256 + o[i + 1]; s += Z[n % 45] + Z[Math.floor(n / 45) % 45] + Z[Math.floor(n / 2025)]; } else s += Z[o[i] % 45] + Z[Math.floor(o[i] / 45)]; } return s; }
  function versOctets(s) {
    const r = []; for (let i = 0; i < s.length; i += 3) { const a = V[s[i]], b = V[s[i + 1]], c = V[s[i + 2]]; if (a === undefined || b === undefined) return null; if (i + 2 < s.length) { const n = a + b * 45 + c * 2025; if (!(n < 65536)) return null; r.push(n >> 8, n & 255); } else { const n = a + b * 45; if (n > 255) return null; r.push(n); } } return Uint8Array.from(r);
  }
  const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }), crc = o => { let c = ~0; for (const x of o) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const hasard = g => { let a = Math.imul(g + 1, 0x9e3779b1) | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (t ^ (t >>> 14)) >>> 0; }; }; // non linéaire : les mélanges restent indépendants
  function masque(n, k, id) { // blocs mélangés dans la trame n
    const m = new Uint32Array(Math.ceil(k / 32)); if (n < k) { m[n >> 5] |= 1 << (n & 31); return m; }
    const h = hasard(n + id * 65537); for (let i = 0; i < 4; i++) h(); let q = 0; for (let i = 0; i < k; i++) if (h() & 0x10000) { m[i >> 5] |= 1 << (i & 31); q++; } if (!q) { const i = h() % k; m[i >> 5] |= 1 << (i & 31); } return m;
  }
  const MAX = 400;
  // ----- Ordinateur -----
  function emetteur(objet, taille) {
    const z = fflate.deflateSync(new TextEncoder().encode(JSON.stringify(objet)), { level: 9 }), k = Math.ceil(z.length / taille), c = crc(z), id = c & 0xffff; if (k > MAX) return null;
    const blocs = Array.from({ length: k }, (_, i) => { const b = new Uint8Array(taille); b.set(z.subarray(i * taille, (i + 1) * taille)); return b; });
    return { k, octets: z.length, trame(n) { n %= 65536; const o = new Uint8Array(11 + taille), m = masque(n, k, id), L = z.length; o.set([n >> 8, n & 255, L >> 16, (L >> 8) & 255, L & 255, taille >> 8, taille & 255, c >>> 24, (c >> 16) & 255, (c >> 8) & 255, c & 255]); for (let i = 0; i < k; i++) if (m[i >> 5] >>> (i & 31) & 1) for (let j = 0, b = blocs[i]; j < taille; j++) o[11 + j] ^= b[j]; return 'L1' + PRODUIT + versTexte(o); } };
  }
  // ----- Téléphone -----
  function recepteur() {
    let c = -1, k = 0, taille = 0, L = 0, rang = 0, lignes = [], vues = new Set();
    return {
      get rang() { return rang; }, get k() { return k; },
      lire(s) { // 'autre' : autre logiciel ; 'inconnu' : QR code étranger ; true : lecture terminée
        if (!/^L1[A-Z]/.test(s)) return 'inconnu'; if (s[2] !== PRODUIT) return 'autre'; const o = versOctets(s.slice(3)); if (!o || o.length < 12) return 'inconnu';
        const n = o[0] * 256 + o[1], l = o[2] * 65536 + o[3] * 256 + o[4], t = o[5] * 256 + o[6], q = ((o[7] << 24) | (o[8] << 16) | (o[9] << 8) | o[10]) >>> 0; if (!t || !l || o.length !== 11 + t || Math.ceil(l / t) > MAX) return 'inconnu';
        if (q !== c || t !== taille || l !== L) { c = q; taille = t; L = l; k = Math.ceil(l / t); rang = 0; lignes = new Array(k); vues = new Set(); } // l'ordinateur a changé de lecture : on recommence
        if (vues.has(n) || rang === k) return rang === k; vues.add(n);
        const m = masque(n, k, c & 0xffff), b = o.slice(11);
        for (let i = 0; i < k; i++) { if (!(m[i >> 5] >>> (i & 31) & 1)) continue; const g = lignes[i]; if (!g) { lignes[i] = { m, b }; rang++; break; } for (let j = 0; j < m.length; j++) m[j] ^= g.m[j]; for (let j = 0; j < t; j++) b[j] ^= g.b[j]; }
        return rang === k;
      },
      resultat() {
        for (let i = k - 1; i >= 0; i--) for (let a = 0; a < i; a++) { const g = lignes[a], d = lignes[i]; if (g.m[i >> 5] >>> (i & 31) & 1) { for (let j = 0; j < g.m.length; j++) g.m[j] ^= d.m[j]; for (let j = 0; j < taille; j++) g.b[j] ^= d.b[j]; } }
        const z = new Uint8Array(k * taille); lignes.forEach((g, i) => z.set(g.b, i * taille)); const x = z.subarray(0, L); if (crc(x) !== c) return null;
        try { return JSON.parse(new TextDecoder().decode(fflate.inflateSync(x))); } catch (e) { return null; }
      }
    };
  }
  const api = { emetteur, recepteur, versTexte, versOctets, PRODUIT };
  if (typeof module !== 'undefined' && module.exports) { racine.fflate = require('./fflate.js'); module.exports = api; } else racine.Liaison = api;
})(typeof window !== 'undefined' ? window : globalThis);
