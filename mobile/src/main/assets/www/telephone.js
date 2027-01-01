/* AMEDIS pro Asso — liaison entre l'ordinateur et le téléphone (2.3.0)
   1. Un seul scan relie le téléphone : ensuite, l'ordinateur et le téléphone se mettent à jour seuls, dans les deux sens, sur le même Wi-Fi
      (ou le partage de connexion du téléphone, même sans Internet). C'est l'ordinateur qui appelle : aucun réglage du pare-feu Windows.
   2. Sans réseau : suite de QR codes, de l'écran de l'ordinateur vers le téléphone, et de l'écran du téléphone vers la webcam. */
(function (root) {
  'use strict';
  const Y = root.Synchro, L = root.Liaison, MOB = document.documentElement.classList.contains('android'), PREF = 'AMASSO1|', PORT = 47321;
  const AUTRE = MOB ? "l'ordinateur" : 'le téléphone', A_AUTRE = MOB ? "à l'ordinateur" : 'au téléphone', DE_AUTRE = MOB ? "de l'ordinateur" : 'du téléphone', ENTREE = MOB ? 'Ordinateur' : 'Téléphone';
  let C, S, A, M, G, $, $$, esc, toast, modale, confirmer, conf = null, tourEnCours = false, derniereTouche = 0;
  const vu = {};   // état de chaque téléphone : { ok, le, texte, recherche, pris }
  const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('');
  const maintenant = () => new Date().toISOString(), quand = (d) => d ? new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'jamais';
  const sauverConf = () => A.liaisonEcrireConfig(conf);
  const permis = (silence) => {
    if (!C.estTresorier()) { if (!silence) toast('Réservé au trésorier (administrateur).', 'err'); return false; }
    if (S.lic && S.lic.lectureSeule) { if (!silence) toast('Lecture seule : ' + S.lic.message, 'err'); return false; }
    return true;
  };

  // ------------------------------------------------------------ mémoire des échanges, par appareil et par exercice
  const nomLien = (id, ex) => `${id}_${ex}`.replace(/[^\w-]/g, '');
  async function lireLien(id, ex) { try { const t = await A.synchroLire(nomLien(id, ex)); return t ? JSON.parse(t) : Y.nouveauLien(); } catch (e) { return Y.nouveauLien(); } }
  const ecrireLien = (id, ex, E) => A.synchroEcrire({ nom: nomLien(id, ex), texte: E ? JSON.stringify(E) : '' });

  // ------------------------------------------------------------ remplacer l'exercice ouvert sans gêner la saisie
  function occupe() {
    if (!$('#modale-fond').classList.contains('masque') || $('.palette-fond') || $('#fp-tous')) return true;
    const a = document.activeElement;
    return !!(a && a.closest && a.closest('#vue') && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.value !== a.defaultValue) || Date.now() - derniereTouche < 3000;
  }
  function rafraichir() {
    if ($('#ecran-app').classList.contains('masque')) return;
    const v = $('#vue'), y = v.scrollTop, t = $$('.tableau-conteneur', v).map(x => [x.scrollTop, x.scrollLeft]);
    C.allerA(S.vue); v.scrollTop = y; $$('.tableau-conteneur', v).forEach((x, i) => { if (t[i]) { x.scrollTop = t[i][0]; x.scrollLeft = t[i][1]; } });
  }
  async function remplacer(neuf) {
    const s = S.session; Object.keys(s).forEach(k => { delete s[k]; }); Object.assign(s, neuf);
    await C.enregistrer(true); rafraichir();
  }

  // ------------------------------------------------------------ fusion avec les données reçues
  function demanderChoix(f, r) {
    return modale({ titre: `${f.conflits.length} donnée(s) modifiée(s) des deux côtés`, large: true,
      corps: `<p style="margin-top:0">La même information a changé sur cet appareil et sur ${AUTRE}. Choisissez celle à garder. La dernière modifiée est déjà cochée.</p>
        <div class="tableau-conteneur" style="max-height:52vh"><table class="tab tab-compact"><tr><th>Information</th><th>${MOB ? 'Ce téléphone' : 'Cet ordinateur'}</th><th>${MOB ? 'Ordinateur' : 'Téléphone'}</th></tr>
        ${f.conflits.map((c, i) => `<tr><td>${esc(Y.nommer(c.cle, f.plat))}</td>${['l', 'r'].map(q => `<td><label class="case"><input type="radio" name="cf-${i}" value="${q}" ${c.defaut === q ? 'checked' : ''}> ${esc(Y.direValeur(c.cle, c[q]))}</label></td>`).join('')}</tr>`).join('')}</table></div>`,
      boutons: [{ lib: 'Plus tard', val: null }, { lib: 'Garder ces choix', classe: 'btn-primaire', val: (m) => Object.fromEntries(f.conflits.map((c, i) => [c.cle, $(`input[name="cf-${i}"]:checked`, m).value])) }] });
  }
  /** f : données reçues à plat ; d : { E, anc, le, j, photos, hph, de } ; rend null si l'utilisateur remet à plus tard */
  async function fusionnerIci(f, d) {
    const E = d.E, B = Y.commun(E, d.anc), o = { pc: MOB ? 'r' : 'l', recent: String(d.le || '') > String(S.session.modifieLe || '') ? 'r' : 'l' };
    let m = Y.fusionner(B, Y.plat(S.session), f, o);
    if (m.conflits.length) { o.choix = await demanderChoix(m, d); if (!o.choix) return null; m = Y.fusionner(B, Y.plat(S.session), f, o); }
    let photos = Y.photosDe(S.session), chPhotos = false;
    if (d.hph) { const hl = Y.hachePhotos(photos), r = Y.fusionPhotos(E.photos, hl, d.hph, o.recent), n = {}; Object.keys(r).forEach(k => { const v = r[k] === 'l' ? photos[k] : r[k] === 'r' ? (d.photos || {})[k] : null; if (v) n[k] = v; if (v !== photos[k] && (v || photos[k])) chPhotos = true; }); photos = n; }
    const neuf = Y.deplat(m.plat, S.session, photos), nj = Y.fusionJournal(neuf, Y.journalRecu(d.j));
    if (m.bilan.change) G.journaliser(neuf, C.parQui(), 'Synchronisation', `Reçu ${d.nom ? 'de ' + d.nom : DE_AUTRE} : ${m.bilan.texte}`);
    const avis = m.alertes.map(a => Y.direAlerte(a, m.plat)); avis.forEach(t => G.journaliser(neuf, C.parQui(), 'Synchronisation : à vérifier', t));
    neuf.modifieLe = [S.session.modifieLe, d.le].filter(Boolean).sort().pop() || maintenant();
    if (m.bilan.change || nj || chPhotos) await remplacer(neuf);
    E.recu = Y.memoriser(E, f); const acq = E.snaps.find(x => x.h === d.anc); if (acq && acq.le) E.acq = acq.le;
    return { texte: m.bilan.texte || (chPhotos ? 'photos mises à jour' : ''), change: m.bilan.change || chPhotos, avis, h: Y.hachePlat(Y.plat(S.session)) };
  }
  function montrerAvis(r) {
    if (r && r.avis.length) modale({ titre: 'Synchronisation : à vérifier', corps: `<ul class="tel-avis">${r.avis.map(t => `<li>${esc(t)}</li>`).join('')}</ul><p class="aide">Ces remarques sont aussi dans le journal (Paramètres).</p>`, boutons: [{ lib: 'Compris', classe: 'btn-primaire', val: null }] });
  }

  // ------------------------------------------------------------ ordinateur : synchronisation par le réseau
  async function appeler(a, op, d) {
    const r = await A.liaisonAppeler({ cle: a.cle, ip: a.ip, port: a.port || PORT, corps: Object.assign({ op, jeton: a.jeton, n: a.n = (a.n || 0) + 1 }, d) });
    if (r.erreur) { const e = new Error(r.erreur); e.code = r.code; throw e; } return r;
  }
  async function joindre(a, force) {
    const v = vu[a.id || a.cle] = vu[a.id || a.cle] || {};
    const salut = { op: 'bonjour', de: conf.id, nom: conf.nom, serie: a.serie };
    let r = a.ip ? await A.liaisonChercher({ cle: a.cle, ips: [a.ip], port: PORT, corps: salut }) : null;
    if (!r && (force || Date.now() - (v.recherche || 0) > 60000)) { v.recherche = Date.now(); r = await A.liaisonChercher({ cle: a.cle, ips: null, port: PORT, corps: salut }); }
    if (!r) { v.ok = false; return false; }
    Object.assign(a, { ip: r.ip, jeton: r.reponse.jeton, n: 0, id: r.reponse.de, nom: r.reponse.nom }); vu[a.id] = Object.assign(v, { ok: true }); return true;
  }
  /** Un tour complet avec un téléphone : prendre, fusionner, renvoyer */
  async function synchroniser(a, force) {
    if (!await joindre(a, force)) return { absent: true };
    const ex = Y.idExercice(S.session), v = vu[a.id], e = await appeler(a, 'etat', { ex });
    let hl = Y.hachePlat(Y.plat(S.session)), hp = Y.hachePhotos(Y.photosDe(S.session)), bilan = null;
    const E = await lireLien(a.id, ex), cp = (x) => Y.empreinte(JSON.stringify(Object.keys(x).sort().map(k => [k, x[k]])));
    const fini = async () => { a.dernier = maintenant(); await sauverConf(); return { ok: true, bilan }; };
    if (!e.absent && e.h === hl && e.hp === cp(hp)) { if (E.recu !== hl || !E.photos) { E.recu = Y.memoriser(E, Y.plat(S.session)); E.photos = hp; await ecrireLien(a.id, ex, E); } return fini(); }
    if (!e.absent && !(e.occupe && v.pris === e.h + e.hp)) {
      const r = await appeler(a, 'prends', { ex, hp });
      if (occupe()) return { occupe: true };
      bilan = await fusionnerIci(r.f, { E, anc: r.anc, le: r.le, j: r.j, photos: r.photos, hph: r.hph, nom: a.nom });
      if (!bilan) return { attente: true };
      v.pris = e.h + e.hp; await ecrireLien(a.id, ex, E); hp = Y.hachePhotos(Y.photosDe(S.session)); e.hph = r.hph;
    }
    if (e.occupe) { bilan = bilan || {}; bilan.occupe = true; return fini(); }
    const f = Y.plat(S.session), ph = Y.photosDe(S.session), env = {}, hph = e.hph || {}; hl = Y.hachePlat(f);
    Object.keys(ph).forEach(k => { if (hph[k] !== hp[k]) env[k] = ph[k]; });
    const m = await appeler(a, 'mets', { ex, attendu: e.absent ? null : e.h, h: hl, hp, photos: env, f, j: S.session.journal, cree: S.session.creeLe, le: S.session.modifieLe, nom: C.nomExercice(S.session.params) });
    if (m.repete) return fini();
    E.recu = Y.memoriser(E, f); E.photos = hp; await ecrireLien(a.id, ex, E); return fini();
  }
  async function tour(force) {
    if (MOB || tourEnCours || !conf || !S.session || S.verrouille) return;
    const l = conf.appareils.filter(a => a.cle); if (!l.length || !(force || conf.auto) || !permis(!force) || (!force && occupe())) return;
    tourEnCours = true;
    try {
      for (const a of l) {
        let r; try { r = await synchroniser(a, force); } catch (e) { r = { erreur: C.nettoyerErreur(e) }; }
        const v = vu[a.id || a.cle] = vu[a.id || a.cle] || {};
        v.texte = r.erreur ? 'Problème : ' + r.erreur : r.absent ? "Non joint. Ouvrez l'application sur le téléphone, sur le même Wi-Fi." : r.attente ? 'En attente de vos choix.' : r.occupe ? 'Reprise dès que votre saisie est terminée.' : r.bilan && r.bilan.occupe ? "Le téléphone est en cours de saisie, il recevra la suite juste après." : 'À jour.';
        v.ok = !r.absent && !r.erreur;
        if (r.bilan && r.bilan.change) toast(`📱 Reçu de ${a.nom} : ${r.bilan.texte}`, 'ok');
        else if (force) toast(`${a.nom || 'Téléphone'} : ${v.texte}`, v.ok ? 'ok' : 'err');
        montrerAvis(r.bilan && r.bilan.avis ? r.bilan : null);
      }
    } finally { tourEnCours = false; majVue(); }
  }
  let rappel = null;
  const apresEnregistrement = () => { if (MOB || !conf) return; clearTimeout(rappel); rappel = setTimeout(() => { if (Object.values(vu).some(x => x.ok)) tour(false); }, 3500); };

  // ------------------------------------------------------------ ordinateur : relier un téléphone (un seul scan)
  async function relier() {
    if (!permis()) return;
    const serie = 'T' + (conf.compteur + 1), a = { cle: hex(32), serie, id: '', nom: 'Téléphone' }; let fini = false, trouve = false;
    const p = modale({ titre: 'Relier un téléphone', large: true, corps: `<div class="tel-scan"><canvas id="tl-qr" role="img" aria-label="QR code à scanner avec le téléphone"></canvas><div>
        <ol><li>Mettez le téléphone et cet ordinateur sur <b>le même Wi-Fi</b>, ou connectez l'ordinateur au <b>partage de connexion</b> du téléphone. Internet n'est pas nécessaire.</li>
        <li>Sur le téléphone, ouvrez <b>AMEDIS pro Asso Mobile</b>, menu <b>Ordinateur</b>, puis <b>Scanner l'ordinateur</b>.</li><li>Visez ce carré. Un seul scan suffit, une fois pour toutes.</li></ol>
        <p id="tl-etat" class="tel-etat" role="status">En attente du téléphone…</p><p class="aide">Ne laissez personne d'autre scanner ce code : il donne accès à l'exercice.</p></div></div>`,
      boutons: [{ lib: 'Fermer', val: null }], apresOuverture: (m) => dessinerQR($('#tl-qr', m), `${PREF}${a.cle}|${serie}|${conf.id}|${conf.nom.replace(/\|/g, ' ')}`, false) });
    p.then(() => { fini = true; });
    while (!fini && !trouve) { try { trouve = await joindre(a, true); } catch (e) { /* on continue */ } if (!trouve) await new Promise(r => setTimeout(r, 1200)); }
    if (!trouve) return;
    conf.compteur++; conf.appareils = conf.appareils.filter(x => x.id !== a.id).concat([a]); conf.auto = true; await sauverConf();
    if (!fini) { const b = $('.modale-pied .btn'); if (b) b.click(); await p; }
    toast(`${a.nom} est relié. Première mise à jour en cours…`, 'ok'); derniereTouche = 0; await tour(true); if (S.vue === 'telephone') C.allerA('telephone');
  }

  // ------------------------------------------------------------ QR codes
  function dessinerQR(c, texte, alphanum) {
    const q = root.qrcode(0, 'L'); q.addData(texte, alphanum ? 'Alphanumeric' : 'Byte'); q.make();
    const m = q.getModuleCount(), t = m + 8, e = Math.max(2, Math.floor(900 / t)); if (c.width !== t * e) c.width = c.height = t * e;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
    for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) if (q.isDark(a, b)) g.fillRect((b + 4) * e, (a + 4) * e, e, e);
  }
  const ceNom = () => MOB ? conf.pc && conf.pc.id : (conf.appareils.find(a => a.id === conf.dernierQR) || conf.appareils[conf.appareils.length - 1] || {}).id;
  async function montrer() {
    if (!permis()) return; if (!S.session) return toast("Ouvrez d'abord un exercice.", 'err');
    await C.enregistrer(true);
    if (!MOB && conf.appareils.length > 1) {
      const i = await modale({ titre: 'Quel téléphone ?', corps: `<select class="entree" id="ts-app" style="width:100%">${conf.appareils.map(a => `<option value="${a.id}" ${a.id === conf.dernierQR ? 'selected' : ''}>${esc(a.nom)} (série ${esc(a.serie)})</option>`).join('')}<option value="nouveau">Un autre téléphone</option></select>`,
        boutons: [{ lib: 'Annuler', val: null }, { lib: 'Continuer', classe: 'btn-primaire', val: (m) => $('#ts-app', m).value }] });
      if (!i) return; conf.dernierQR = i;
    }
    const ex = Y.idExercice(S.session), id = (conf.dernierQR === 'nouveau' ? '' : ceNom()) || 'nouveau', serie = MOB ? G.serie : (conf.appareils.find(a => a.id === id) || {}).serie || 'T' + (conf.compteur + 1);
    let complet = id === 'nouveau', em, n, ms, min, k = 0;
    const corps = `<div class="tel-scan"><canvas id="ts-qr" role="img" aria-label="Suite de QR codes"></canvas><div><ol>${MOB
      ? "<li>Sur l'ordinateur : menu <b>Téléphone</b>, puis <b>Lire le téléphone avec la webcam</b>.</li><li>Montez la luminosité du téléphone et présentez cet écran à la webcam, à 15 ou 20 cm.</li><li>Ne bougez plus jusqu'au signal de l'ordinateur.</li>"
      : "<li>Sur le téléphone : <b>AMEDIS pro Asso Mobile</b>, menu <b>Ordinateur</b>, puis <b>Scanner l'ordinateur</b>.</li><li>Visez le carré et gardez le téléphone immobile jusqu'à la fin.</li>"}</ol>
      <p id="ts-info" class="tel-etat"></p><div class="groupe-btn"><button class="btn btn-petit" data-ts="0">Normal</button><button class="btn btn-petit" data-ts="1">Plus facile à lire</button></div>
      <label class="case" style="margin-top:10px"><input type="checkbox" id="ts-tout" ${complet ? 'checked' : ''}> Tout renvoyer (si ${AUTRE} le demande)</label><p class="aide" id="ts-photos"></p></div></div>`;
    await modale({ titre: `Montrer ${A_AUTRE}`, large: true, corps, boutons: [{ lib: 'Terminé', classe: 'btn-primaire', val: null }], apresOuverture: async (m) => {
      const c = $('#ts-qr', m), info = $('#ts-info', m), ouvert = () => c.isConnected && !$('#modale-fond').classList.contains('masque');
      const pas = () => { if (!ouvert()) { A.garderEcran(false); return; } dessinerQR(c, em.trame(n++), true); min = setTimeout(pas, ms); };
      const lancer = async () => {
        clearTimeout(min); const E = await lireLien(id, ex), x = Object.assign(Y.paquet(E, S.session, complet), { de: conf.id, app: conf.nom, serie });
        const nouveau = E.snaps.find(s => s.h === x.h); nouveau.le = nouveau.le || maintenant(); await ecrireLien(id, ex, E);
        const [taille, v] = MOB ? [[170, 260], [90, 350]][k] : [[380, 190], [170, 300]][k]; em = L.emetteur(x, taille);
        $$('[data-ts]', m).forEach(b => b.classList.toggle('btn-primaire', +b.dataset.ts === k));
        $('#ts-photos', m).textContent = x.photos ? 'Les photos ne passent pas par les QR codes : elles suivront par le Wi-Fi.' : '';
        if (!em) { info.textContent = k ? 'Trop de données pour ce mode. Revenez à « Normal ».' : 'Trop de données pour des QR codes. Utilisez « Relier un téléphone » (Wi-Fi).'; c.width = c.width; return; }
        n = 0; ms = v; const d = Math.max(3, Math.ceil(em.k * v / 1000 * 1.6)); info.textContent = em.k === 1 ? 'Un seul QR code à lire.' : `${em.k} QR codes en boucle, environ ${d < 90 ? d + ' secondes' : Math.ceil(d / 60) + ' minutes'}.`; A.garderEcran(true); pas();
      };
      $$('[data-ts]', m).forEach(b => { b.onclick = () => { k = +b.dataset.ts; lancer(); }; }); $('#ts-tout', m).onchange = (e) => { complet = e.target.checked; lancer(); }; lancer();
    } });
    clearTimeout(min); A.garderEcran(false);
  }
  /** Appareil photo ou webcam ; lu(texte, dire, jauge) rend true quand la lecture est finie */
  async function camera(titre, aide, lu) {
    if (!root.jsQR) await new Promise(r => { const s = document.createElement('script'); s.src = 'jsqr.js'; s.onload = s.onerror = r; document.head.appendChild(s); });
    let flux = null, fini = false, resultat = false;
    const arret = () => { fini = true; if (flux) flux.getTracks().forEach(t => t.stop()); A.garderEcran(false); };
    const p = modale({ titre, large: !MOB, corps: `<div class="tel-oeil"><video playsinline muted class="${MOB ? '' : 'miroir'}"></video><i></i></div><div class="tel-jauge"><i></i></div><p id="tc-etat" class="tel-etat" role="status">${aide}</p>`, boutons: [{ lib: 'Annuler', val: null }],
      apresOuverture: async (m) => {
        const v = $('video', m), dire = (t) => { const x = $('#tc-etat', m); if (x) x.textContent = t; };
        try { flux = await navigator.mediaDevices.getUserMedia({ audio: false, video: Object.assign({ width: { ideal: 1280 }, height: { ideal: 720 } }, MOB ? { facingMode: 'environment' } : {}) }); }
        catch (e) { return dire(/NotFound|DevicesNotFound/.test(e.name) ? "Aucune webcam sur cet ordinateur. Utilisez « Relier un téléphone » : le Wi-Fi met à jour dans les deux sens, sans webcam." : /NotAllowed|Permission/.test(e.name) ? (MOB ? "L'appareil photo n'est pas autorisé. Autorisez-le dans les réglages Android de l'application." : "La webcam est bloquée. Dans Windows : Paramètres, Confidentialité, Caméra, autorisez les applications de bureau.") : "La caméra n'a pas pu s'ouvrir. Fermez les autres logiciels qui l'utilisent, puis recommencez."); }
        if (fini) return arret(); A.garderEcran(true);
        try { const t = flux.getVideoTracks()[0], q = t.getCapabilities ? t.getCapabilities() : {}; if (q.focusMode && q.focusMode.includes('continuous')) await t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) { /* mise au point fixe */ }
        v.srcObject = flux; await v.play().catch(() => {}); const z = document.createElement('canvas'), g = z.getContext('2d', { willReadFrequently: true });
        const pas = () => {
          if (fini) return;
          if (v.videoWidth) {
            const c = Math.min(v.videoWidth, v.videoHeight), t = Math.min(c, 720); if (z.width !== t) z.width = z.height = t; g.drawImage(v, (v.videoWidth - c) / 2, (v.videoHeight - c) / 2, c, c, 0, 0, t, t);
            const q = root.jsQR(g.getImageData(0, 0, t, t).data, t, t, { inversionAttempts: 'dontInvert' });
            if (q && q.data && lu(q.data, dire, (x) => { $('.tel-jauge i', m).style.width = x * 100 + '%'; })) { resultat = true; arret(); if (navigator.vibrate) navigator.vibrate(120); $('.modale-pied .btn', m).click(); return; }
          }
          setTimeout(pas, 15);
        }; pas();
      } });
    await p; arret(); return resultat;
  }
  async function scanner() {
    if (!permis()) return; const R = L.recepteur(); let lien = null, paquet = null;
    await camera(MOB ? "Scanner l'ordinateur" : 'Lire le téléphone avec la webcam', MOB ? "Sur l'ordinateur : menu Téléphone, puis « Relier un téléphone ». Visez le carré." : "Sur le téléphone : menu Ordinateur, puis « Montrer à l'ordinateur ». Présentez son écran à la webcam, à 15 ou 20 cm.", (t, dire, jauge) => {
      if (MOB && t.startsWith(PREF)) { lien = t.slice(PREF.length).split('|'); return /^[0-9a-f]{64}$/.test(lien[0]) && lien.length === 4; }
      const r = R.lire(t); if (r === 'autre') { dire("Ce QR code vient d'un autre logiciel AMEDIS."); return false; } if (r === 'inconnu') { dire(`Ce QR code ne vient pas ${DE_AUTRE}.`); return false; }
      jauge(R.rang / R.k); dire(`Lecture : ${Math.floor(R.rang / R.k * 100)} %. Ne bougez pas.`); if (r !== true) return false; paquet = R.resultat(); return true;
    });
    if (lien) return accepterLien(lien); if (paquet) return recevoirPaquet(paquet);
  }
  async function recevoirPaquet(x) {
    try {
      if (x.v !== 1 || !x.ex || x.de === conf.id) throw new Error(x.de === conf.id ? 'Ce code vient de cet appareil.' : 'Données incomprises. Mettez les deux logiciels à jour.');
      if (MOB) { if (!conf.pc || conf.pc.id !== x.de) conf.pc = { id: x.de, nom: x.app, cle: conf.pc && conf.pc.id === x.de ? conf.pc.cle : '' }; if (!conf.serie && x.serie) { conf.serie = x.serie; G.serie = x.serie; } }
      else {
        const neuf = await lireLien('nouveau', x.ex); if (!(await A.synchroLire(nomLien(x.de, x.ex))) && neuf.snaps.length) { await ecrireLien(x.de, x.ex, neuf); await ecrireLien('nouveau', x.ex, null); }
        let a = conf.appareils.find(y => y.id === x.de); if (!a) { a = { id: x.de, cle: '', serie: x.serie, nom: x.app }; conf.appareils.push(a); if (x.serie === 'T' + (conf.compteur + 1)) conf.compteur++; } a.dernier = maintenant(); conf.dernierQR = x.de;
      }
      await sauverConf();
      const E = await lireLien(x.de, x.ex), f = Y.lirePaquet(E, x);
      if (!S.session || Y.idExercice(S.session) !== x.ex) {
        const c = await trouver(x.ex);
        if (c) await C.ouvrir(c.chemin);
        else { const neuf = Y.deplat(f, { creeLe: x.cree }, {}, []); Y.fusionJournal(neuf, Y.journalRecu(x.j)); neuf.modifieLe = x.le; if (MOB) neuf.params.publication.auto = false; if (!await C.creerExercice(neuf, C.nomExercice(neuf.params))) return; E.recu = Y.memoriser(E, f); await ecrireLien(x.de, x.ex, E); return toast(`Exercice ${x.nom} reçu ${DE_AUTRE}.`, 'ok'); }
        if (!S.session || Y.idExercice(S.session) !== x.ex) return;
      }
      const r = await fusionnerIci(f, { E, anc: x.anc, le: x.le, j: x.j, nom: x.app }); if (!r) return toast('Mise à jour remise à plus tard. Rien n\'a changé.', ''); await ecrireLien(x.de, x.ex, E); majVue();
      const reste = r.h !== x.h;
      const v = await modale({ titre: 'Mise à jour terminée', corps: `<p style="margin-top:0">${r.change ? `Reçu ${x.app ? 'de ' + esc(x.app) : DE_AUTRE} : <b>${esc(r.texte)}</b>.` : 'Aucune nouveauté à recevoir.'}</p>${r.avis.length ? `<h4>À vérifier</h4><ul class="tel-avis">${r.avis.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        <p>${reste ? `Cet appareil a des saisies que ${AUTRE} n'a pas encore.` : 'Les deux appareils sont identiques.'}</p>`, boutons: reste ? [{ lib: 'Plus tard', val: null }, { lib: `Montrer ${A_AUTRE}`, classe: 'btn-primaire', val: 1 }] : [{ lib: 'Fermer', classe: 'btn-primaire', val: null }] });
      if (v) montrer();
    } catch (e) { toast('Mise à jour impossible : ' + C.nettoyerErreur(e), 'err'); }
  }
  /** Exercice déjà présent sur cet appareil (même s'il n'est pas ouvert) */
  async function trouver(ex) {
    if (S.session && Y.idExercice(S.session) === ex) return { chemin: S.chemin, s: S.session, ouvert: true };
    for (const r of await A.recents()) { if (r.erreur) continue; try { const s = await A.lireExercice(r.chemin); if (Y.idExercice(s) === ex) return { chemin: r.chemin, s: M.normaliser(s) }; } catch (e) { /* fichier illisible */ } }
    return null;
  }

  // ------------------------------------------------------------ téléphone : répondre à l'ordinateur
  let jeton = '', dernierN = 0, file = Promise.resolve();
  async function accepterLien([cle, serie, id, nom]) {
    conf.pc = { id, nom, cle }; conf.serie = serie; G.serie = serie; await sauverConf(); ecouter();
    toast(`Code lu. ${nom} envoie l'exercice, gardez l'application ouverte…`, 'ok'); majVue();
  }
  function ecouter() { if (!MOB || !conf.pc || !conf.pc.cle) return; jeton = hex(8); dernierN = 0; A.liaisonDemarrer(conf.pc.cle).then(() => {}, e => toast(C.nettoyerErreur(e), 'err')); }
  async function repondre(q) {
    if (q.op === 'bonjour') { if (q.de !== conf.pc.id) throw new Error('Ordinateur inconnu.'); jeton = hex(8); dernierN = 0; conf.pc.nom = q.nom; vu.pc = { ok: true, le: Date.now() }; majVue(); return { jeton, de: conf.id, nom: conf.nom }; }
    if (q.jeton !== jeton || !(q.n > dernierN)) throw new Error('Session périmée.'); dernierN = q.n; vu.pc = { ok: true, le: Date.now() };
    const c = await trouver(q.ex), cp = (x) => Y.empreinte(JSON.stringify(Object.keys(x).sort().map(k => [k, x[k]])));
    if (q.op === 'etat') { if (!c) return { absent: true }; const hp = Y.hachePhotos(Y.photosDe(c.s)); if (c.ouvert) conf.pc.dernier = maintenant(); return { h: Y.hachePlat(Y.plat(c.s)), hp: cp(hp), hph: hp, occupe: !!(c.ouvert && occupe()) }; }
    if (q.op === 'prends') { const ph = Y.photosDe(c.s), hph = Y.hachePhotos(ph), env = {}; Object.keys(ph).forEach(k => { if (q.hp[k] !== hph[k]) env[k] = ph[k]; }); const E = await lireLien(conf.pc.id, q.ex); return { f: Y.plat(c.s), hph, photos: env, j: c.s.journal, le: c.s.modifieLe, anc: E.recu }; }
    if (q.op === 'mets') {
      if (S.lic && S.lic.lectureSeule) throw new Error('Le téléphone est en lecture seule (licence).');
      const l = c ? c.s : { creeLe: q.cree }, ph0 = c ? Y.photosDe(c.s) : {}, h0 = Y.hachePhotos(ph0), ph = {};
      if (c && Y.hachePlat(Y.plat(c.s)) !== q.attendu || c && c.ouvert && occupe()) return { repete: true };
      Object.keys(q.hp).forEach(k => { const v = h0[k] === q.hp[k] ? ph0[k] : q.photos[k]; if (v) ph[k] = v; });
      const neuf = Y.deplat(q.f, l, ph, c ? c.s.journal : []); Y.fusionJournal(neuf, q.j); neuf.modifieLe = q.le;
      const avant = c ? Y.hachePlat(Y.plat(c.s)) : '';
      if (c && c.ouvert) await remplacer(neuf);
      else if (c) await A.enregistrer({ chemin: c.chemin, donnees: neuf, sauvegardeForcee: true });
      else { neuf.params.publication.auto = false; const r = await A.creerSession({ nom: q.nom, donnees: neuf }); if (!S.session && !$('#ecran-accueil').classList.contains('masque')) { await C.ouvrir(r.chemin); } else C.accueilSiVisible(); }
      const E = await lireLien(conf.pc.id, q.ex); E.recu = Y.memoriser(E, q.f); E.photos = q.hp; await ecrireLien(conf.pc.id, q.ex, E);
      conf.pc.dernier = maintenant(); await sauverConf(); if (avant !== q.h) toast(c ? `💻 Mis à jour depuis ${conf.pc.nom}` : `💻 Exercice reçu de ${conf.pc.nom}`, 'ok'); majVue(); return { h: q.h };
    }
    throw new Error('Demande inconnue.');
  }
  root.__liaisonDemande = (id) => { file = file.then(async () => { let r; try { r = await repondre(JSON.parse(A.liaisonLire(id))); } catch (e) { r = { erreur: C.nettoyerErreur(e) }; } A.liaisonRepondre(id, JSON.stringify(r)); }); };

  // ------------------------------------------------------------ écran « Téléphone » (ordinateur) ou « Ordinateur » (téléphone)
  function majVue() { if (S.vue === 'telephone' && S.session && !$('#ecran-app').classList.contains('masque') && $('#tel-etat-reseau')) etatReseau(); }
  function etatReseau() {
    const z = $('#tel-etat-reseau'); if (!z) return;
    if (MOB) {
      const p = conf.pc && conf.pc.cle ? conf.pc : null, actif = vu.pc && Date.now() - vu.pc.le < 45000;
      z.innerHTML = p ? `<div class="tel-app"><span class="tel-pt ${actif ? 'ok' : ''}"></span><div><b>${esc(p.nom)}</b><small>${actif ? 'Relié en ce moment' : "En attente de l'ordinateur (même Wi-Fi, logiciel ouvert)"}</small><small>Dernière mise à jour : ${quand(p.dernier)}</small></div><button class="btn btn-petit" data-oter="pc">Délier</button></div>` : '<p class="aide">Aucun ordinateur relié pour le moment.</p>';
    } else z.innerHTML = conf.appareils.length ? conf.appareils.map((a, i) => { const v = vu[a.id] || {}; return `<div class="tel-app"><span class="tel-pt ${v.ok ? 'ok' : ''}"></span><div><b>${esc(a.nom)}</b><small>${a.cle ? esc(v.texte || 'Recherche en cours…') : 'Par QR codes seulement'}</small><small>Dernière mise à jour : ${quand(a.dernier)} · reçus ${esc(S.session.params.exercice)}-${esc(a.serie)}-…</small></div><button class="btn btn-petit" data-oter="${i}">Délier</button></div>`; }).join('') : '<p class="aide">Aucun téléphone relié pour le moment.</p>';
    $$('[data-oter]', z).forEach(b => { b.onclick = async () => {
      if (!permis() || !await confirmer('Délier', `Les deux appareils ne se mettront plus à jour. Les données restent sur chacun.`, 'Délier', true)) return;
      if (MOB) { conf.pc = null; A.liaisonArreter(); } else conf.appareils.splice(+b.dataset.oter, 1); await sauverConf(); etatReseau();
    }; });
  }
  function vue() {
    const d = C.estTresorier() ? '' : 'disabled';
    C.actionsEntete(!MOB && conf.appareils.some(a => a.cle) ? `<button class="btn btn-primaire" id="tel-go" ${d}>Synchroniser maintenant</button>` : '');
    $('#vue').innerHTML = `<div class="tel-grille"><div class="carte"><h3>1. Automatique, par le Wi-Fi</h3>
        <p>Un seul scan relie les deux appareils. Ensuite, chaque saisie passe toute seule <b>du PC au téléphone et du téléphone au PC</b>, en quelques secondes, photos comprises.</p>
        <div id="tel-etat-reseau"></div>
        <div class="groupe-btn" style="margin-top:12px"><button class="btn btn-primaire" id="tel-lier" ${d}>${MOB ? "Scanner l'ordinateur" : 'Relier un téléphone'}</button></div>
        ${MOB ? '' : `<label class="case" style="margin-top:10px"><input type="checkbox" id="tel-auto" ${conf.auto ? 'checked' : ''} ${d}> Synchroniser automatiquement</label>`}
        <p class="aide">Les deux appareils doivent être sur le même Wi-Fi, ou l'ordinateur sur le partage de connexion du téléphone. Internet n'est pas nécessaire. ${MOB ? "Gardez cette application ouverte pendant la mise à jour." : "L'application doit être ouverte sur le téléphone."}</p></div>
      <div class="carte"><h3>2. Sans aucun réseau, par QR codes</h3>
        <p>Les données passent d'un écran à l'autre par une suite de QR codes. Seules les nouveautés sont envoyées après la première fois.</p>
        <div class="tel-sens"><div><b>Du PC au téléphone</b><button class="btn" id="tel-pc" ${d}>${MOB ? "Scanner l'écran de l'ordinateur" : 'Montrer au téléphone'}</button></div>
        <div><b>Du téléphone au PC</b><button class="btn" id="tel-tel" ${d}>${MOB ? "Montrer à l'ordinateur" : 'Lire le téléphone avec la webcam'}</button></div></div>
        <p class="aide">Pour le sens téléphone vers PC, l'ordinateur doit avoir une webcam. Les photos ne passent que par le Wi-Fi.</p></div>
      <div class="carte tel-large"><h3>Comment les saisies sont réunies</h3><ul class="tel-avis"><li>Ce qui est saisi d'un seul côté est ajouté de l'autre.</li><li>Deux encaissements sur la même case sont additionnés et signalés : vérifiez que ce n'est pas le même paiement saisi deux fois.</li><li>Si la même information a changé des deux côtés, le logiciel vous demande laquelle garder.</li><li>Les reçus du téléphone ont leur propre série (par exemple ${esc(S.session.params.exercice)}-T1-0001), donc jamais deux reçus avec le même numéro.</li><li>Les comptes et mots de passe restent propres à chaque appareil.</li></ul></div></div>`;
    etatReseau();
    $('#tel-lier').onclick = MOB ? scanner : relier; $('#tel-pc').onclick = MOB ? scanner : montrer; $('#tel-tel').onclick = MOB ? montrer : scanner;
    if ($('#tel-go')) $('#tel-go').onclick = () => { derniereTouche = 0; tour(true); };
    if ($('#tel-auto')) $('#tel-auto').onchange = async (e) => { conf.auto = e.target.checked; await sauverConf(); if (conf.auto) tour(false); };
  }

  async function brancher(c) {
    C = c; ({ S, A, M, G, $, $$, esc, toast, modale, confirmer } = c);
    const lib = $('#nav a[data-vue="telephone"]'); if (lib) lib.lastChild.textContent = ENTREE;
    ['keydown', 'pointerdown'].forEach(e => document.addEventListener(e, () => { derniereTouche = Date.now(); }, true));
    conf = Object.assign({ id: hex(6), appareils: [], compteur: 0, auto: true, pc: null, serie: '' }, await A.liaisonConfig());
    conf.nom = await A.liaisonPoste(); await sauverConf(); if (conf.serie && MOB) G.serie = conf.serie;
    if (MOB) {
      ecouter(); setInterval(majVue, 10000);
      const b = document.createElement('button'); b.className = 'btn btn-grand'; b.id = 'btn-recevoir-pc'; b.textContent = "Recevoir l'exercice du PC (scanner)"; b.onclick = scanner; $('.accueil-actions').appendChild(b);
    } else { setInterval(() => tour(false), 15000); setTimeout(() => tour(false), 4000); }
  }
  root.Telephone = { brancher, vue, apresEnregistrement, titre: MOB ? "Liaison avec l'ordinateur" : 'Liaison avec le téléphone', recevoirPaquet, tour };
})(window);
