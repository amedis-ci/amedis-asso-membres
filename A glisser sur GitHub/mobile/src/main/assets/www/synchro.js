/* AMEDIS pro Asso — fusion des saisies de l'ordinateur et du téléphone (2.3.0).
   L'exercice est mis « à plat » (une ligne par donnée), puis fusionné à trois voies : dernier état commun, appareil local, autre appareil.
   Rien n'est écrasé en silence : ce qui a changé d'un seul côté est repris, deux encaissements s'additionnent, et une même donnée
   modifiée différemment des deux côtés est signalée (conflit). Fonctionne dans le logiciel et sous Node (tests). */
(function (root) {
  'use strict';
  const A = root.Asso || require('./modele.js'), G = root.Gestion || require('./gestion.js');
  const T = '\t';
  const COLL = ['membres', 'cotisations', 'depenses', 'dons', 'recus', 'reunions', 'evenements', 'transferts', 'opsAppli'];
  const SOUS = { cotisations: { versements: 2, modes: 2, du: 1 }, reunions: { presences: 1 } };
  const HORS = new Set(['format', 'version', 'creeLe', 'modifieLe', 'sceau', 'journal', 'journalBase', 'params', 'budget', 'categories', ...COLL]);
  const PUB_LOCAL = new Set(['dernier', 'dernierEtat', 'auto']);
  const arr = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const egal = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
  const clone = (o) => o === undefined ? undefined : JSON.parse(JSON.stringify(o));

  /** Empreinte courte et rapide (comparaison d'états, pas de sécurité) */
  function empreinte(t, g) {
    let a = 0xdeadbeef ^ (g || 0), b = 0x41c6ce57 ^ (g || 0);
    for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }
  const hachePlat = (f) => { const t = Object.keys(f).sort().map(k => k + T + JSON.stringify(f[k])).join('\n'); return empreinte(t) + empreinte(t, 7); };
  /** Identité d'un exercice : la même pour toutes ses copies, sur tous les appareils */
  const idExercice = (s) => empreinte(`${s.creeLe || ''}|${s.params.exercice}`);

  // ---------------------------------------------------------------- mise à plat
  function plat(s) {
    const f = {}, poser = (k, v) => { if (v !== undefined) f[k] = clone(v); };
    Object.entries(s.params).forEach(([k, v]) => {
      if (k === 'secours' || k === 'logo') return;
      if (k === 'publication') return Object.entries(v || {}).forEach(([x, y]) => { if (!PUB_LOCAL.has(x)) poser(['p', k, x].join(T), y); });
      if (k === 'reportCaisses') return Object.entries(v || {}).forEach(([x, y]) => poser(['p', k, x].join(T), y));
      poser('p' + T + k, v);
    });
    COLL.forEach(c => (s[c] || []).forEach(o => {
      if (!o || !o.id) return;
      const sous = SOUS[c] || {};
      Object.entries(o).forEach(([k, v]) => {
        const b = [c, o.id, k].join(T);
        if (c === 'membres' && k === 'photo') return;
        if (k === 'du' && o.amende) return;   // recalculé à partir des présences
        if (!sous[k] || !v || typeof v !== 'object') return poser(b, v);
        Object.entries(v).forEach(([x, y]) => { if (sous[k] === 1) poser(b + T + x, y); else Object.entries(y || {}).forEach(([w, z]) => poser(b + T + x + T + w, z)); });
      });
    }));
    (s.categories || []).forEach(c => { f['c' + T + c] = 1; });
    ['recettes', 'depenses'].forEach(q => Object.entries((s.budget || {})[q] || {}).forEach(([k, v]) => poser(['b', q, k].join(T), v)));
    Object.keys(s).forEach(k => { if (!HORS.has(k)) poser('r' + T + k, s[k]); });
    return f;
  }
  /** Reconstruit l'exercice ; « local » donne l'ordre des listes et ce qui reste propre à l'appareil */
  function deplat(f, local, photos, journal) {
    const l = local || {}, lp = l.params || {}, s = { format: 'AMEDISPROASSO', version: l.version || 1, creeLe: l.creeLe };
    s.params = { publication: {}, reportCaisses: {} }; s.budget = { recettes: {}, depenses: {} }; s.categories = [];
    const rec = {}; COLL.forEach(c => { rec[c] = new Map(); });
    Object.keys(f).forEach(k => {
      const c = k.split(T), v = clone(f[k]);
      if (c[0] === 'p') { if (c.length === 3) s.params[c[1]][c[2]] = v; else s.params[c[1]] = v; return; }
      if (c[0] === 'c') { s.categories.push(c[1]); return; }
      if (c[0] === 'b') { s.budget[c[1]][c.slice(2).join(T)] = v; return; }
      if (c[0] === 'r') { s[c[1]] = v; return; }
      const m = rec[c[0]]; if (!m) return;
      if (!m.has(c[1])) m.set(c[1], {}); const o = m.get(c[1]);
      if (c.length === 3) o[c[2]] = v;
      else if (c.length === 4) (o[c[2]] = o[c[2]] || {})[c[3]] = v;
      else { const x = o[c[2]] = o[c[2]] || {}; (x[c[3]] = x[c[3]] || {})[c[4]] = v; }
    });
    COLL.forEach(c => {
      const pos = new Map((l[c] || []).map((o, i) => [o.id, i])), L = [...rec[c].values()].filter(o => o.id);
      s[c] = L.map((o, i) => [pos.has(o.id) ? pos.get(o.id) : 1e6 + i, o]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    });
    const pc = new Map((l.categories || []).map((c, i) => [c, i])); s.categories = s.categories.map((c, i) => [pc.has(c) ? pc.get(c) : 1e6 + i, c]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    s.reunions.forEach(u => { u.presences = u.presences || {}; u.amendes = u.amendes || {}; });
    s.cotisations.forEach(k => { k.versements = k.versements || {}; k.modes = k.modes || {}; if (k.amende || k.arriere) k.du = k.du || {}; });
    if (lp.secours) s.params.secours = lp.secours;
    PUB_LOCAL.forEach(x => { const v = (lp.publication || {})[x]; if (v !== undefined) s.params.publication[x] = v; });
    const ph = photos || photosDe(l);
    s.params.logo = ph.logo || ''; s.membres.forEach(m => { m.photo = ph[m.id] || ''; });
    s.journal = journal || l.journal || []; if (l.journalBase) s.journalBase = l.journalBase;
    A.normaliser(s); regrouperAmendes(s); G.majAmendes(s);
    return s;
  }
  /** Chaque appareil peut avoir créé sa cotisation « Amendes » : une seule est gardée */
  function regrouperAmendes(s) {
    const l = s.cotisations.filter(k => k.amende).sort((a, b) => a.id < b.id ? -1 : 1); if (l.length < 2) return;
    const g = l[0];
    l.slice(1).forEach(k => {
      Object.entries(k.versements).forEach(([m, c]) => Object.entries(c).forEach(([j, v]) => { const x = g.versements[m] = g.versements[m] || {}; x[j] = arr((x[j] || 0) + v); }));
      Object.entries(k.modes || {}).forEach(([m, c]) => { g.modes[m] = Object.assign({}, c, g.modes[m]); });
      s.recus.forEach(r => r.lignes.forEach(x => { if (x.kid === k.id) x.kid = g.id; }));
    });
    s.cotisations = s.cotisations.filter(k => !k.amende || k === g);
  }

  // ---------------------------------------------------------------- photos et logo (transmis par le réseau seulement)
  function photosDe(s) { const r = {}; if (s.params && s.params.logo) r.logo = s.params.logo; (s.membres || []).forEach(m => { if (m.photo) r[m.id] = m.photo; }); return r; }
  const hachePhotos = (p) => { const r = {}; Object.keys(p).forEach(k => { r[k] = empreinte(p[k]); }); return r; };
  /** base, hl, hr : empreintes ; rend { clé: 'l' | 'r' | null (retirée) } */
  function fusionPhotos(base, hl, hr, recent) {
    const r = {}; new Set([...Object.keys(hl), ...Object.keys(hr)]).forEach(k => {
      const b = (base || {})[k], l = hl[k], d = hr[k];
      r[k] = l === d ? 'l' : (base && l === b) || (!base && !l) ? (d ? 'r' : null) : (base && d === b) || (!base && !d) ? (l ? 'l' : null) : !l ? 'r' : !d ? 'l' : recent;
    }); return r;
  }

  // ---------------------------------------------------------------- différences
  function ecarts(b, f) { const d = {}; Object.keys(f).forEach(k => { if (!egal(f[k], b[k])) d[k] = f[k]; }); const x = Object.keys(b).filter(k => !(k in f)); return { m: d, s: x }; }
  function appliquerEcarts(b, d) { const f = Object.assign({}, b); d.s.forEach(k => { delete f[k]; }); return Object.assign(f, d.m); }

  // ---------------------------------------------------------------- fusion
  const fiche = (k) => { const c = k.split(T); return COLL.includes(c[0]) ? c[0] + T + c[1] : null; };
  function grouper(f) { const g = {}; Object.keys(f).forEach(k => { const x = fiche(k); if (x) (g[x] = g[x] || []).push(k); }); return g; }
  /** Montants encaissés par cellule, pour les reçus que l'autre appareil n'a pas */
  function recusPropres(f, autre) {
    const c = {}, liste = [];
    Object.keys(f).forEach(k => {
      const p = k.split(T); if (p[0] !== 'recus' || p[2] !== 'lignes' || (autre[['recus', p[1], 'id'].join(T)] !== undefined)) return;
      if (f[['recus', p[1], 'annule'].join(T)]) return;
      const mid = f[['recus', p[1], 'membreId'].join(T)]; liste.push(p[1]);
      f[k].forEach(l => { const q = ['cotisations', l.kid, 'versements', mid, l.j].join(T); c[q] = arr((c[q] || 0) + l.montant); });
    });
    return { c, liste };
  }
  /** B : dernier état commun (ou null) ; L : local ; R : autre appareil.
      o.recent : 'l' ou 'r' (dernier modifié, proposé par défaut) ; o.pc : 'l' ou 'r' (quel côté est l'ordinateur) ; o.choix : { clé: 'l' | 'r' } */
  function fusionner(B, L, R, o) {
    o = o || {}; const recent = o.recent || 'l', pc = o.pc || 'l', choix = o.choix || {};
    const conflits = [], alertes = [], M = {};
    const b0 = B || {}; let l = L, r = R;
    // 1. fiches supprimées d'un côté : la suppression passe, sauf si l'autre appareil a modifié la fiche entre-temps
    if (B) {
      const gb = grouper(B), gl = grouper(L), gr = grouper(R);
      const touchee = (x, g, f) => {
        if (g[x].length !== gb[x].length || g[x].some(k => !egal(f[k], B[k]))) return true;
        const [c, id] = x.split(T); if (c !== 'membres') return false;
        return Object.keys(f).some(k => { if (k in B) return false; const p = k.split(T); return (p[0] === 'recus' && p[2] === 'membreId' && f[k] === id) || (p[3] === id && (p[2] === 'versements' || p[2] === 'presences')); });
      };
      const garder = (x, cote) => { alertes.push({ type: 'garde', fiche: x, cote }); const s = {}; gb[x].forEach(k => { s[k] = B[k]; }); return s; };
      Object.keys(gb).forEach(x => {
        if (!gl[x] && gr[x] && touchee(x, gr, R)) l = Object.assign({}, l, garder(x, 'l'));
        else if (!gr[x] && gl[x] && touchee(x, gl, L)) r = Object.assign({}, r, garder(x, 'r'));
      });
    }
    const xl = recusPropres(l, r), xr = recusPropres(r, l);
    const poser = (k, v) => { if (v !== undefined) M[k] = v; };
    new Set([...Object.keys(l), ...Object.keys(r)]).forEach(k => {
      const a = l[k], d = r[k], b = b0[k], c = k.split(T);
      // 2. encaissements : deux reçus émis sur la même case s'additionnent
      if (c[0] === 'cotisations' && c[2] === 'versements') {
        const el = xl.c[k] || 0, er = xr.c[k] || 0;
        if (el && er) { alertes.push({ type: 'double', cle: k, l: el, r: er, meme: el === er }); return poser(k, arr((a || 0) + er)); }
        if (!egal(a, d) && (el || er) && arr((a || 0) + er) === arr((d || 0) + el)) return poser(k, arr((a || 0) + er));
      }
      if (egal(a, d)) return poser(k, a);
      if (k === 'p' + T + 'prochainRecu') return poser(k, Math.max(Number(a) || 1, Number(d) || 1));
      if (c[0] === 'p' && c[1] === 'publication' && a !== undefined && d !== undefined && !B) return poser(k, pc === 'l' ? a : d);
      if (B ? egal(a, b) : a === undefined) return poser(k, d);
      if (B ? egal(d, b) : d === undefined) return poser(k, a);
      // 3. la même donnée a changé des deux côtés
      if (c[0] === 'c') return poser(k, 1);
      if (c[0] === 'opsAppli') return poser(k, c[2] === 'marque' ? true : pc === 'l' ? a : d);
      if (c[2] === 'derniereRelance') return poser(k, String(a || '') > String(d || '') ? a : d);
      if (c[2] === 'modes' || (c[0] === 'p' && c[1] === 'publication')) return poser(k, (c[2] === 'modes' ? recent : pc) === 'l' ? a : d);
      const pris = choix[k] || recent;
      conflits.push({ cle: k, l: a, r: d, b, defaut: pris });
      poser(k, pris === 'l' ? a : d);
    });
    renumeroter(M, b0, alertes);
    return { plat: M, conflits, alertes, bilan: resumer(L, M) };
  }
  /** Numéros pris des deux côtés (reçus, membres, dépenses, dons) : le plus récent change de numéro */
  function renumeroter(M, b0, alertes) {
    const naissance = (id) => parseInt(String(id).slice(1, 9), 36) || 0;
    [['recus', 'num'], ['membres', 'ident'], ['depenses', 'numero'], ['dons', 'numero']].forEach(([c, ch]) => {
      const vus = {}, pris = new Set(), l = Object.keys(M).filter(k => { const p = k.split(T); return p[0] === c && p[2] === ch && M[k]; });
      l.forEach(k => pris.add(String(M[k])));
      l.sort((x, y) => (x in b0 ? 0 : 1) - (y in b0 ? 0 : 1) || naissance(x.split(T)[1]) - naissance(y.split(T)[1]) || (x < y ? -1 : 1)).forEach(k => {
        const v = String(M[k]); if (!vus[v]) { vus[v] = 1; return; }
        if (k in b0) return;   // doublon déjà connu des deux appareils : on n'y touche pas
        let n;
        if (c === 'recus') { let i = 66; do n = `${v}-${String.fromCharCode(i++)}`; while (pris.has(n) && i < 91); }
        else { const m = /^(.*?)(\d+)\s*$/.exec(v); const pre = m ? m[1] : v + ' '; let max = 0; pris.forEach(x => { const q = /^(.*?)(\d+)\s*$/.exec(x); if (q && q[1] === pre) max = Math.max(max, +q[2]); }); n = pre + (max + 1); }
        pris.add(n); vus[n] = 1; M[k] = n; alertes.push({ type: 'numero', fiche: c + T + k.split(T)[1], avant: v, apres: n });
        if (c === 'membres') Object.keys(M).forEach(q => { const p = q.split(T); if (p[0] === 'recus' && p[2] === 'membreId' && M[q] === k.split(T)[1]) M[['recus', p[1], 'ident'].join(T)] = n; });
      });
    });
  }
  const NOMS = { membres: ['membre', 'membres'], recus: ['reçu', 'reçus'], depenses: ['dépense', 'dépenses'], dons: ['don', 'dons'], reunions: ['réunion', 'réunions'], evenements: ['événement', 'événements'], cotisations: ['type de cotisation', 'types de cotisation'], transferts: ['transfert', 'transferts'] };
  /** Ce que la fusion change pour l'appareil local, en clair */
  function resumer(L, M) {
    const gl = grouper(L), gm = grouper(M), n = {}, aj = (c, q) => { n[c] = n[c] || { plus: 0, moins: 0, modif: 0 }; n[c][q]++; };
    Object.keys(gm).forEach(x => { const c = x.split(T)[0]; if (!gl[x]) aj(c, 'plus'); else if (gl[x].length !== gm[x].length || gm[x].some(k => !egal(M[k], L[k]))) aj(c, 'modif'); });
    Object.keys(gl).forEach(x => { if (!gm[x]) aj(x.split(T)[0], 'moins'); });
    const mots = (c, v) => `${v} ${NOMS[c][v > 1 ? 1 : 0]}`, t = [];
    Object.entries(n).forEach(([c, v]) => { if (!NOMS[c]) return; if (v.plus) t.push('+ ' + mots(c, v.plus)); if (v.moins) t.push('− ' + mots(c, v.moins)); if (v.modif && c !== 'cotisations') t.push(`${mots(c, v.modif)} mis à jour`); });
    const nv = Object.keys({ ...L, ...M }).filter(k => k.startsWith('cotisations' + T) && k.split(T)[2] === 'versements' && gl[fiche(k)] && !egal(L[k], M[k])).length;
    if (nv) t.push(`${nv} ${nv > 1 ? 'versements' : 'versement'}`); else if (n.cotisations && n.cotisations.modif) t.push('cotisations mises à jour');
    const change = Object.keys(M).length !== Object.keys(L).length || Object.keys(M).some(k => !egal(M[k], L[k]));
    return { change, texte: t.join(', ') || (change ? 'réglages mis à jour' : '') };
  }

  // ---------------------------------------------------------------- journal : réunion des deux journaux, puis nouveau chaînage
  const signature = (x) => [x.le, x.par, x.quoi, x.detail].join('␟');
  function fusionJournal(s, autre) {
    const vus = new Set(s.journal.map(signature)), neufs = (autre || []).filter(x => x && x.le && !vus.has(signature(x)));
    if (!neufs.length) return 0;
    const rompu = !G.verifierJournal(s).ok;
    const j = s.journal.concat(neufs.map(x => ({ le: String(x.le), par: String(x.par || ''), quoi: String(x.quoi || ''), detail: String(x.detail || ''), h: x.h ? 'x' : undefined }))).map((x, i) => [x, i]).sort((a, b) => a[0].le < b[0].le ? -1 : a[0].le > b[0].le ? 1 : a[1] - b[1]).map(x => x[0]);
    const anciens = j.filter(x => !x.h).map(x => { const y = Object.assign({}, x); delete y.h; return y; }), scelles = j.filter(x => x.h);
    s.journal = anciens; if (anciens.length) delete s.journalBase;
    scelles.forEach(x => G.sceller(s, x));
    if (rompu) G.journaliser(s, '', 'Alerte : journal rompu avant la synchronisation', 'la chaîne du journal de cet appareil était déjà rompue');
    return neufs.length;
  }

  // ---------------------------------------------------------------- en clair
  const CHAMPS = { nom: 'nom', prenoms: 'prénoms', contact: 'contact', residence: 'résidence', fonction: 'fonction', genre: 'genre', actif: 'actif', ident: 'identifiant', dateAdhesion: "date d'adhésion", montant: 'montant', designation: 'désignation', date: 'date', categorie: 'catégorie', mode: 'caisse', donateur: 'donateur', objet: 'objet', lieu: 'lieu', pv: 'compte rendu', amendes: 'amendes', montantAttendu: 'montant attendu', montantPeriode: 'montant par mois', colonnes: 'périodes', annule: 'annulation', code: 'code personnel', libelle: 'libellé', cloture: 'clôture' };
  function nommer(k, M) {
    const c = k.split(T), v = (...p) => M[p.join(T)], mb = (id) => `${v('membres', id, 'ident') || ''} ${[v('membres', id, 'nom'), v('membres', id, 'prenoms')].filter(Boolean).join(' ')}`.trim() || 'membre';
    if (c[0] === 'p') return 'Paramètres — ' + (CHAMPS[c[c.length - 1]] || c.slice(1).join(' '));
    if (c[0] === 'b') return 'Budget — ' + (v('cotisations', c[2], 'nom') || c[2]);
    if (c[0] === 'r') return CHAMPS[c[1]] || c[1];
    const quoi = CHAMPS[c[2]] || c[2] || '';
    if (c[0] === 'membres') return `Membre ${mb(c[1])}${quoi ? ' — ' + quoi : ''}`;
    if (c[0] === 'cotisations') { const n = v('cotisations', c[1], 'nom') || 'Cotisation'; return c[2] === 'versements' ? `${n} — ${mb(c[3])} — ${(v('cotisations', c[1], 'colonnes') || [])[c[4]] || ''}` : `${n}${quoi ? ' — ' + quoi : ''}`; }
    if (c[0] === 'reunions') return `${v('reunions', c[1], 'objet') || 'Réunion'} — ${c[2] === 'presences' ? 'présence de ' + mb(c[3]) : quoi}`;
    if (c[0] === 'recus') return `Reçu ${v('recus', c[1], 'num') || ''}${quoi ? ' — ' + quoi : ''}`;
    return `${v(c[0], c[1], 'numero') || ''} ${v(c[0], c[1], 'designation') || v(c[0], c[1], 'libelle') || NOMS[c[0]][0]}${quoi ? ' — ' + quoi : ''}`.trim();
  }
  function direValeur(k, v) {
    const c = k.split(T); if (v === undefined || v === null || v === '') return '(vide)';
    if (c[2] === 'presences') return G.STATUTS[v] || v; if (v === true) return 'oui'; if (v === false) return 'non';
    if (typeof v === 'number') return v.toLocaleString('fr-FR'); if (typeof v === 'object') return v.motif || (Array.isArray(v) ? v.join(', ') : Object.entries(v).map(([a, b]) => `${a} : ${typeof b === 'object' ? '…' : b}`).join(', ')).slice(0, 160); return String(v);
  }
  function direAlerte(a, M) {
    if (a.type === 'double') return `${nommer(a.cle, M)} : un encaissement de chaque côté (${a.l.toLocaleString('fr-FR')} et ${a.r.toLocaleString('fr-FR')}). Ils ont été additionnés${a.meme ? ". Si c'est le même paiement saisi deux fois, corrigez la case et annulez l'un des deux reçus" : ''}.`;
    if (a.type === 'numero') return `${nommer(a.fiche, M)} : le numéro ${a.avant} était pris des deux côtés, celui-ci devient ${a.apres}.`;
    return `${nommer(a.fiche, M)} : supprimé d'un côté mais modifié de l'autre. Il a été gardé.`;
  }

  // ---------------------------------------------------------------- mémoire de la liaison : états déjà échangés avec un autre appareil
  /** E = { snaps: [{ h, f }], recu: empreinte du dernier état reçu, photos: {} } */
  const nouveauLien = () => ({ snaps: [], recu: '', photos: null });
  function memoriser(E, f) {
    const h = hachePlat(f); const deja = E.snaps.find(x => x.h === h); E.snaps = E.snaps.filter(x => x.h !== h).concat([{ h, f, le: deja && deja.le }]);
    while (E.snaps.length > 6) { const i = E.snaps.findIndex(x => x.h !== E.recu); E.snaps.splice(i, 1); }
    return h;
  }
  const etat = (E, h) => (E.snaps.find(x => x.h === h) || {}).f || null;
  /** Dernier état connu des deux appareils : le plus récent entre le dernier reçu et celui que l'autre dit avoir repris */
  function commun(E, anc) { let r = null; E.snaps.forEach(x => { if (x.h === E.recu || x.h === anc) r = x.f; }); return r; }
  /** Ce qu'on montre en QR codes : les écarts avec le dernier état reçu de l'autre, ou tout l'exercice (sans photos) */
  function paquet(E, s, complet) {
    const f = plat(s), b = complet ? null : etat(E, E.recu), anc = E.recu, h = memoriser(E, f);
    const depuis = b && E.acq ? E.acq : '', j = s.journal.filter(x => x.le > depuis).slice(-250).map(x => [x.le, x.par, x.quoi, x.detail, x.h ? 1 : 0]);
    const r = { v: 1, ex: idExercice(s), cree: s.creeLe, nom: `${s.params.sigle || s.params.nom} ${s.params.exercice}`, h, anc, le: s.modifieLe || '', j, photos: Object.keys(photosDe(s)).length };
    if (b) { r.b = E.recu; r.d = ecarts(b, f); } else r.f = f;
    return r;
  }
  function lirePaquet(E, p) {
    let f = p.f; if (!f) { const b = etat(E, p.b); if (!b) throw new Error("Cet appareil n'a pas la base de ces modifications. Sur l'autre appareil, cochez « Tout renvoyer » et recommencez."); f = appliquerEcarts(b, p.d); }
    if (hachePlat(f) !== p.h) throw new Error('Données incomplètes. Recommencez la lecture.');
    return f;
  }
  const journalRecu = (j) => (j || []).map(x => Array.isArray(x) ? { le: x[0], par: x[1], quoi: x[2], detail: x[3], h: x[4] ? 'x' : undefined } : x);

  const api = { nouveauLien, memoriser, commun, paquet, lirePaquet, journalRecu, plat, deplat, hachePlat, idExercice, photosDe, hachePhotos, fusionPhotos, ecarts, appliquerEcarts, fusionner, fusionJournal, nommer, direValeur, direAlerte, empreinte };
  root.Synchro = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
