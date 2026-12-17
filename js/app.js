const IS_PANTALLA = new URLSearchParams(location.search).get('pantalla') === '1';
const DRAW_SPIN_MS = 1100;
const DRAW_TRAVEL_MS = 1400;

const CARD_TYPES = {
  ROJO: { label: 'Cartón Rojo (Normal)', price: 10, cardsPerUnit: 1, colorClass: 'ROJO' },
  VERDE: { label: 'Cartón Verde 2x1', price: 10, cardsPerUnit: 2, colorClass: 'VERDE' },
  NEGRO15: { label: 'Cartón Negro Especial ($15)', price: 15, cardsPerUnit: 1, colorClass: 'NEGRO15' },
  NEGRO20: { label: 'Cartón Negro Magna ($20)', price: 20, cardsPerUnit: 1, colorClass: 'NEGRO20' }
};

const state = {
  corridaNumber: 1,
  selectedType: 'ROJO',
  salesLocked: false,
  physicalLots: [],
  virtualCards: [],
  virtualCounter: 1,
  drawnBalls: [],
  config: {
    pctPremios: 65,
    pctCachito: 10,
    pctAcumulado: 10,
    acumuladoPool: 0,
    cachitoPremio: 0,
    pctCasa: 25,
    pctLinea: 20,
    pctLleno: 80,
    pctJuegoInterno: 10,
    cachitoPool: 0,
    bolaTope: 35,
    bolaReinicio: 35,
    juegosParaSubir: 2,
    juegosSinCaer: 0,
    bankSize: 2000,
    bankPackSize: 400,
    bankSerie: '',
    bankSalt: 'BOLA-DE-ORO-2026'
  },
  session: {
    ventasTotales: 0,
    cartonesTotales: 0,
    premiosPagados: 0,
    utilidadCasa: 0,
    historial: []
  },
  pendingWinner: null,
  autoPauseSec: 5,
  speedFactor: 1,
  voiceOn: true,
  voiceVolume: 0.8,
  voiceRate: 1,
  lastWinner: null,
  patternGame: null,
  paidClaims: [],
  bankPrinted: { ROJO: 0, VERDE: 0, NEGRO15: 0, NEGRO20: 0 },
  bankPackages: [],
  bankSerieTracked: '',
  corridaPremiosPagados: 0,
  acumuladoWonThisCorrida: false,
  acumuladoEnJuego: true,
  partida: 'LINEA',
  acumuladoActivo: false,
  acumuladoBolaSecreta: null,
  cachitoActivo: false,
  cachitoTope: 45,
  cachitoJuegos: 0,
  cachitoIntervalo: 4,
  cachitoWonThisCorrida: false,
  sellers: [],
  consignments: [],
  liqConsignmentId: null,
  operationMode: 'hybrid'
};

// Generador determinista de matriz 5x5 por folio para auditoría
function generateCardMatrix(seedStr) {
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const rand = () => {
    hash += 0x6D2B79F5;
    let t = Math.imul(hash ^ (hash >>> 15), 1 | hash);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const ranges = [
    [1, 15], [16, 30], [31, 45], [46, 60], [61, 75]
  ];
  const cols = ranges.map(([min, max], colIdx) => {
    const pool = [];
    for (let n = min; n <= max; n++) pool.push(n);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, 5);
  });

  const grid = [];
  for (let r = 0; r < 5; r++) {
    const row = [];
    for (let c = 0; c < 5; c++) {
      row.push(r === 2 && c === 2 ? 'FREE' : cols[c][r]);
    }
    grid.push(row);
  }
  return grid;
}

// Color oficial de las bolas por letra (juego clasico de 75 bolas, 15 por letra)
const BALL_COLORS = {
  B: ['#93c5fd', '#2563eb', '#1e40af'],
  I: ['#fca5a5', '#dc2626', '#991b1b'],
  N: ['#ffffff', '#e8ecf1', '#9aa7b5'],
  G: ['#86efac', '#16a34a', '#166534'],
  O: ['#d8b4fe', '#7c3aed', '#5b21b6']
};

function setBallFace(el, n) {
  if (!el) return;
  el.classList.remove('ballface', 'ball-B', 'ball-I', 'ball-N', 'ball-G', 'ball-O');
  if (n == null || isNaN(n)) { el.textContent = '--'; return; }
  const letter = getLetterForNumber(n);
  el.classList.add('ballface', 'ball-' + letter);
  el.innerHTML = `<span class="ball-letter">${letter}</span><span class="ball-circle">${n}</span>`;
}

function getLetterForNumber(n) {
  if (n <= 15) return 'B';
  if (n <= 30) return 'I';
  if (n <= 45) return 'N';
  if (n <= 60) return 'G';
  return 'O';
}

function escHtml(v) {
  return String(v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function formatMoney(val) {
  return '$' + Number(val).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function computeCorridaFinance() {
  const physCards = state.physicalLots.reduce((acc, l) => acc + l.cards, 0);
  const physMoney = state.physicalLots.reduce((acc, l) => acc + l.amount, 0);
  const virtCards = state.virtualCards.length;
  const virtMoney = state.virtualCards.reduce((acc, c) => acc + c.paidAmount, 0);

  const totalCards = physCards + virtCards;
  const totalIncome = physMoney + virtMoney;
  const bolsaPremios = totalIncome * (state.config.pctPremios / 100);
  const aporteAcumulado = totalIncome * (((state.config.pctAcumulado ?? state.config.pctCachito) || 0) / 100);
  const casa = totalIncome * (state.config.pctCasa / 100);

  const premioLinea = bolsaPremios * (state.config.pctLinea / 100);
  const premioLleno = bolsaPremios * (state.config.pctLleno / 100);
  const premioInterno = bolsaPremios * ((state.config.pctJuegoInterno || 0) / 100);
  const acumuladoVivo = (state.config.acumuladoPool || 0) + aporteAcumulado;

  return {
    totalCards,
    totalIncome,
    bolsaPremios,
    aporteAcumulado,
    cachitoPremio: state.config.cachitoPremio || 0,
    casa,
    premioLinea,
    premioLleno,
    premioInterno,
    acumuladoVivo
  };
}

const STORAGE_KEY = 'bolaDeOroBingo.v1';
function saveState() {
  if (IS_PANTALLA) return;
  try {
    const { pendingWinner, ...rest } = state;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
  } catch (e) { /* almacenamiento no disponible */ }
}
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved && typeof saved === 'object') {
      Object.assign(state.config, saved.config || {});
      if (saved.config && saved.config.pctAcumulado === undefined && typeof saved.config.pctCachito === 'number') state.config.pctAcumulado = saved.config.pctCachito;
      if (typeof state.config.acumuladoPool !== 'number') state.config.acumuladoPool = 0;
      if (typeof state.config.cachitoPremio !== 'number') state.config.cachitoPremio = 0;
      state.acumuladoWonThisCorrida = !!(saved.acumuladoWonThisCorrida ?? saved.cachitoWonThisCorrida);
      state.acumuladoEnJuego = saved.acumuladoEnJuego !== false;
      state.partida = PARTIDAS[saved.partida] ? saved.partida : 'LINEA';
      state.acumuladoActivo = saved.acumuladoActivo === true;
      state.acumuladoBolaSecreta = (typeof saved.acumuladoBolaSecreta === 'number') ? saved.acumuladoBolaSecreta : null;
      state.cachitoActivo = saved.cachitoActivo === true;
      state.cachitoTope = saved.cachitoTope || 45;
      state.cachitoJuegos = saved.cachitoJuegos || 0;
      state.cachitoIntervalo = saved.cachitoIntervalo || 4;
      state.cachitoWonThisCorrida = false;
      state.sellers = Array.isArray(saved.sellers) ? saved.sellers : [];
      state.consignments = Array.isArray(saved.consignments) ? saved.consignments : [];
      Object.assign(state.session, saved.session || {});
      state.corridaNumber = saved.corridaNumber || 1;
      state.selectedType = saved.selectedType || 'ROJO';
      state.salesLocked = !!saved.salesLocked;
      state.physicalLots = Array.isArray(saved.physicalLots) ? saved.physicalLots : [];
      state.virtualCards = Array.isArray(saved.virtualCards) ? saved.virtualCards : [];
      state.virtualCounter = saved.virtualCounter || 1;
      state.drawnBalls = Array.isArray(saved.drawnBalls) ? saved.drawnBalls : [];
      state.paidClaims = Array.isArray(saved.paidClaims) ? saved.paidClaims : [];
      state.lastWinner = saved.lastWinner || null;
      state.patternGame = saved.patternGame || null;
      state.bankPrinted = (saved.bankPrinted && typeof saved.bankPrinted === 'object') ? saved.bankPrinted : { ROJO: 0, VERDE: 0, NEGRO15: 0, NEGRO20: 0 };
      state.bankPackages = Array.isArray(saved.bankPackages) ? saved.bankPackages : [];
      state.bankSerieTracked = saved.bankSerieTracked || '';
      state.autoPauseSec = saved.autoPauseSec || 5;
      state.speedFactor = saved.speedFactor || 1;
      state.voiceOn = saved.voiceOn !== false;
      state.voiceVolume = (typeof saved.voiceVolume === 'number') ? saved.voiceVolume : 0.8;
      state.voiceRate = (typeof saved.voiceRate === 'number') ? saved.voiceRate : 1;
      state.operationMode = saved.operationMode || 'hybrid';
    }
  } catch (e) { /* estado guardado ilegible: se arranca limpio */ }
}
function restoreControlsFromState() {
  const chkAcumView = document.getElementById('chkAcumuladoEnJuego');
  if (chkAcumView) chkAcumView.checked = state.acumuladoEnJuego !== false;
  document.getElementById('corridaNumber').value = state.corridaNumber;
  document.getElementById('cfgPctPremios').value = state.config.pctPremios;
  document.getElementById('cfgPctAcumulado').value = (state.config.pctAcumulado ?? state.config.pctCachito ?? 10);
  document.getElementById('cfgPctCasa').value = state.config.pctCasa;
  document.getElementById('cfgPctLinea').value = state.config.pctLinea;
  const cfgPctInternoView = document.getElementById('cfgPctInterno');
  if (cfgPctInternoView) cfgPctInternoView.value = state.config.pctJuegoInterno || 0;
  document.getElementById('cfgPctLleno').value = state.config.pctLleno;
  document.getElementById('cfgCachitoPremio').value = state.config.cachitoPremio || 0;
  document.getElementById('cfgBolaTope').value = state.config.bolaTope;
  document.getElementById('cfgJuegosSubir').value = state.config.juegosParaSubir;
  const cfgBankSizeEl = document.getElementById('cfgBankSize');
  if (!state.config.bankSize || state.config.bankSize < 2000) state.config.bankSize = 2000;
  if (cfgBankSizeEl) cfgBankSizeEl.value = state.config.bankSize;
  const cfgBankSaltEl = document.getElementById('cfgBankSalt');
  if (cfgBankSaltEl) cfgBankSaltEl.value = state.config.bankSalt;
  const bankSizeViewEl = document.getElementById('bankSizeView');
  if (bankSizeViewEl) bankSizeViewEl.value = state.config.bankSize;
  const bankSerieViewEl = document.getElementById('bankSerie');
  if (bankSerieViewEl) bankSerieViewEl.value = state.config.bankSerie || '';
  renderBankStatus();
  document.getElementById('operationMode').value = state.operationMode;
  const autoSel = document.getElementById('autoInterval');
  if (autoSel) autoSel.value = String(state.autoPauseSec || 5);
  const speedSel = document.getElementById('speedFactor');
  if (speedSel) speedSel.value = String(state.speedFactor || 1);
  const voiceToggleEl = document.getElementById('voiceToggle');
  if (voiceToggleEl) voiceToggleEl.checked = state.voiceOn !== false;
  const voiceVolumeEl = document.getElementById('voiceVolume');
  if (voiceVolumeEl) voiceVolumeEl.value = Math.round((state.voiceVolume ?? 0.8) * 100);
  const voiceRateEl = document.getElementById('voiceRate');
  if (voiceRateEl) voiceRateEl.value = Math.round((state.voiceRate ?? 1) * 100);
  document.querySelectorAll('.color-option').forEach(b => b.classList.toggle('active', b.dataset.type === state.selectedType));
  if (state.drawnBalls.length > 0) {
    const last = state.drawnBalls[state.drawnBalls.length - 1];
    const label = `${getLetterForNumber(last)}-${last}`;
    document.getElementById('currentBall').textContent = label;
    document.getElementById('virtualCurrentBall').textContent = label;
    document.getElementById('recentBallsList').innerHTML = state.drawnBalls.slice(-5).reverse()
      .map(b => `<span class="mini-ball">${getLetterForNumber(b)}-${b}</span>`).join('');
    setBallFace(document.getElementById('podiumBall'), last);
    setBallFace(document.getElementById('currentBall'), last);
  }
  if (state.salesLocked) {
    document.getElementById('cabinaStatusText').textContent = 'Venta cerrada · Sorteo en curso.';
  }
  renderHistory();
  applyOperationMode();
}

function updateUI() {
  const pzNow = document.getElementById('prizesNow');
  if (pzNow && !IS_PANTALLA) pzNow.innerHTML = prizesStripHTML(computeCorridaFinance());
  const bAcu = document.getElementById('btnAuthAcumulado');
  if (bAcu && !IS_PANTALLA) {
    bAcu.textContent = state.acumuladoActivo ? 'Desactivar El Acumulado' : 'Autorizar El Acumulado';
    bAcu.classList.toggle('btn-gold', state.acumuladoActivo);
    const st = document.getElementById('acumuladoAuthStatus');
    if (st) st.textContent = state.acumuladoActivo ? `ACTIVO · bola secreta #${state.acumuladoBolaSecreta} (solo admin) · cae una sola vez y vuelve a ceros.` : 'No activo: el Acumulado solo crece.';
  }
  const cAmt = document.getElementById('cachitoAmountCabina');
  if (cAmt && document.activeElement !== cAmt) cAmt.value = state.config.cachitoPremio || 0;
  const cCfg = document.getElementById('cfgCachitoPremio');
  if (cCfg && document.activeElement !== cCfg) cCfg.value = state.config.cachitoPremio || 0;
  const bCac = document.getElementById('btnAuthCachito');
  if (bCac && !IS_PANTALLA) {
    bCac.textContent = state.cachitoActivo ? 'Desactivar El Cachito' : 'Autorizar El Cachito';
    bCac.classList.toggle('btn-gold', state.cachitoActivo);
    const stc = document.getElementById('cachitoAuthStatus');
    if (stc) stc.textContent = state.cachitoActivo ? `ACTIVO · ${formatMoney(state.config.cachitoPremio || 0)} · cae con el lleno entre la bola 40 y la #${state.cachitoTope}, en la partida Cachito.` : `No activo · ${formatMoney(state.config.cachitoPremio || 0)} · ventana: bola 40 a #${state.cachitoTope}.`;
  }
  const pSel = document.getElementById('partidaSelect');
  if (pSel && !IS_PANTALLA) {
    pSel.value = state.partida || 'LINEA';
    const ps = document.getElementById('partidaStatus');
    if (ps) { const pd = partidaActual(); ps.textContent = `En juego: ${pd.name} — paga: ${pd.desc}.`; }
  }
  const cpl = document.getElementById('cabinaPartidaLabel');
  if (cpl && !IS_PANTALLA) cpl.textContent = `Partida en juego: ${partidaActual().name} — se elige en Taquilla, paso 1.`;
  renderPatternUI();
  const bwEl = document.getElementById('btnHideWinner');
  if (bwEl) bwEl.classList.toggle('hidden', !state.lastWinner);
  const fin = computeCorridaFinance();
  const typeObj = CARD_TYPES[state.selectedType];

  document.getElementById('headerCachitoAmount').textContent = formatMoney(fin.acumuladoVivo);
  document.getElementById('headerCachitoLimit').textContent = state.acumuladoActivo ? `ACTIVO · Sale hasta Bola #${state.config.bolaTope}` : 'Acumulado no activo';

  document.getElementById('lblCorridaNum').textContent = state.corridaNumber;
  document.getElementById('cabinaCorridaNum').textContent = state.corridaNumber;
  document.getElementById('kpiCartones').textContent = fin.totalCards;
  document.getElementById('kpiIngreso').textContent = formatMoney(fin.totalIncome);
  document.getElementById('kpiBolsa').textContent = formatMoney(fin.bolsaPremios);
  document.getElementById('kpiAporteCachito').textContent = formatMoney(fin.aporteAcumulado);

  document.getElementById('lblPctLinea').textContent = state.config.pctLinea;
  document.getElementById('lblPctLleno').textContent = state.config.pctLleno;
  document.getElementById('lblBolaTope1').textContent = state.config.bolaTope;
  document.getElementById('kpiPremioLinea').textContent = formatMoney(fin.premioLinea);
  document.getElementById('kpiPremioLleno').textContent = formatMoney(fin.premioLleno);
  document.getElementById('kpiTotalConCachito').textContent = formatMoney(fin.premioLleno + fin.acumuladoVivo);

  document.getElementById('virtualPriceLabel').textContent = `${typeObj.label.split(' ')[1]} $${typeObj.price}`;
  document.getElementById('virtualCachitoInfo').textContent = `${formatMoney(fin.acumuladoVivo)} (Bola ≤ ${state.config.bolaTope})`;

  // Cabina Cachito status
  const ballCount = state.drawnBalls.length;
  document.getElementById('ballCount').textContent = ballCount;
  document.getElementById('virtualBallCount').textContent = ballCount;
  const alertBar = document.getElementById('cachitoAlertBar');
  if (!state.acumuladoActivo) {
    alertBar.className = 'cachito-live-status closed';
    alertBar.innerHTML = `ACUMULADO NO AUTORIZADO: sigue creciendo (${formatMoney(fin.acumuladoVivo)}) · Autorízalo con el botón para ponerlo en juego.`
  } else if (ballCount <= (state.acumuladoBolaSecreta || state.config.bolaTope)) {
    alertBar.className = 'cachito-live-status active';
    alertBar.innerHTML = `ACUMULADO AUTORIZADO: cae con un cartón lleno hasta la bola secreta (tope #${state.config.bolaTope}) · ${formatMoney(fin.acumuladoVivo)}`
  } else {
    alertBar.className = 'cachito-live-status closed';
    alertBar.innerHTML = `ACUMULADO AUTORIZADO: la bola secreta ya pasó en esta corrida · se vuelve a sortear en la siguiente.`
  }

  // Sesión
  document.getElementById('sesVentasTotales').textContent = formatMoney(state.session.ventasTotales);
  document.getElementById('sesCartonesTotales').textContent = state.session.cartonesTotales;
  document.getElementById('sesPremiosPagados').textContent = formatMoney(state.session.premiosPagados);
  document.getElementById('sesUtilidadCasa').textContent = formatMoney(state.session.utilidadCasa);
  const sAcum = document.getElementById('sesAcumuladoFondo');
  if (sAcum) sAcum.textContent = formatMoney(fin.acumuladoVivo);
  const sCach = document.getElementById('sesCachitoFijo');
  if (sCach) sCach.textContent = formatMoney(state.config.cachitoPremio || 0);

  renderLotsTable();
  renderSellers();
  renderVendorOptions();
  renderConsignments();
  renderLiqPanel();
  renderMasterBoard();
  renderVirtualCards();
  saveState();
}

function updateRangePreview() {
  const start = parseInt(document.getElementById('folioStart').value, 10) || 0;
  const end = parseInt(document.getElementById('folioEnd').value, 10) || 0;
  const typeObj = CARD_TYPES[state.selectedType];
  const preview = document.getElementById('rangePreview');

  if (end < start || start <= 0) {
    preview.innerHTML = `<span style="color:#b91c1c">El folio final debe ser mayor o igual al inicial.</span>`;
    return;
  }
  const cards = end - start + 1;
  if (state.selectedType === 'VERDE' && cards % 2 !== 0) {
    preview.innerHTML = `<span style="color:#b45309">Cartones: <strong>${cards}</strong> · En Verde 2x1 la cantidad de folios debe ser par (2 cartones por $10).</span>`;
    return;
  }
  const units = cards / typeObj.cardsPerUnit;
  const amount = units * typeObj.price;
  preview.innerHTML = `Cartones en rango: <strong>${cards}</strong> | Unidades cobradas: <strong>${units}</strong> | Total a cobrar: <strong>${formatMoney(amount)}</strong>`;
}

function registerPhysicalRange() {
  const msg = document.getElementById('taquillaMsg');
  if (state.salesLocked) {
    msg.textContent = 'La venta de esta corrida ya está cerrada.';
    return;
  }
  const serie = document.getElementById('folioSerie').value.trim().toUpperCase();
  const start = parseInt(document.getElementById('folioStart').value, 10);
  const end = parseInt(document.getElementById('folioEnd').value, 10);
  const vsel = document.getElementById('vendorSelect');
  const seller = state.sellers.find(x => x.id === parseInt(vsel ? vsel.value : '', 10) && x.active) || null;
  const vendor = seller ? seller.name : 'Taquilla Principal';
  const typeObj = CARD_TYPES[state.selectedType];

  if (!start || !end || end < start) {
    msg.textContent = 'Verifica que el folio inicial y final sean válidos.';
    return;
  }
  if (end > state.config.bankSize) {
    msg.textContent = `Ese rango pasa del tamaño del banco (${state.config.bankSize} folios por color). Un folio fuera del banco no existe y no se puede vender.`;
    return;
  }
  const cards = end - start + 1;
  if (state.selectedType === 'VERDE' && cards % 2 !== 0) {
    msg.textContent = 'Promoción Verde 2x1 requiere un rango con número par de folios.';
    return;
  }

  // Verificar traslape en misma serie (lotes vendidos y entregas abiertas)
  const overlap = state.physicalLots.some(l => l.serie === serie && !(end < l.start || start > l.end))
    || state.consignments.some(c => c.status === 'EN_PODER' && c.serie === serie && !(end < c.start || start > c.end));
  if (overlap) {
    msg.textContent = 'Error: Ese rango de folios se traslapa con otro lote vendido o con una entrega abierta a un vendedor.';
    return;
  }

  if (seller) {
    // ENTREGA EN CONSIGNACION: no es venta todavia; entra al liquidar
    state.consignments.push({ id: Date.now(), sellerId: seller.id, sellerName: seller.name, serie, type: state.selectedType, start, end, cards, soldRanges: [], status: 'EN_PODER', returned: 0, soldCards: 0 });
    document.getElementById('folioStart').value = end + 1;
    document.getElementById('folioEnd').value = end + 20;
    msg.textContent = `Entrega en consignación a ${seller.name}: ${serie}${String(start).padStart(4, '0')} al ${serie}${String(end).padStart(4, '0')} (${cards} cartones). NO cuenta como venta hasta que liquide.`;
    updateRangePreview();
    updateUI();
    return;
  }

  const units = cards / typeObj.cardsPerUnit;
  const amount = units * typeObj.price;

  state.physicalLots.push({
    id: Date.now(),
    vendor,
    type: state.selectedType,
    serie,
    start,
    end,
    cards,
    amount
  });

  document.getElementById('folioStart').value = end + 1;
  document.getElementById('folioEnd').value = end + 20;
  msg.textContent = `Lote registrado: ${serie}${String(start).padStart(4, '0')} al ${serie}${String(end).padStart(4, '0')} (${formatMoney(amount)}).`;
  updateRangePreview();
  updateUI();
}

/* ================= VENDEDORES Y CONSIGNACION =================
   Regla de Luis (2026-12-16): el folio entregado a un vendedor NO es venta.
   Solo entra como vendido lo que el vendedor liquida; el resto se devuelve
   y no entra al sorteo ni puede cobrar premio. */
function addSeller() {
  const nameEl = document.getElementById('sellerName');
  const phoneEl = document.getElementById('sellerPhone');
  const msg = document.getElementById('sellerMsg');
  const name = (nameEl.value || '').trim();
  if (!name) { msg.textContent = 'Escribe el nombre del vendedor.'; return; }
  if (state.sellers.some(x => x.name.toLowerCase() === name.toLowerCase())) { msg.textContent = 'Ese vendedor ya está dado de alta.'; return; }
  state.sellers.push({ id: Date.now(), name, phone: (phoneEl.value || '').trim(), active: true });
  nameEl.value = ''; phoneEl.value = '';
  msg.textContent = `Vendedor dado de alta: ${name}. Ya puedes entregarle folios desde el formulario de rangos.`;
  saveState();
  updateUI();
}
window.deleteSeller = function (id) {
  const sv = state.sellers.find(x => x.id === id);
  if (!sv) return;
  const abiertas = state.consignments.filter(c => c.sellerId === id && c.status === 'EN_PODER');
  if (abiertas.length) {
    const msg = document.getElementById('sellerMsg');
    if (msg) msg.textContent = `No se puede eliminar a ${sv.name}: aún tiene ${abiertas.length} entrega(s) sin liquidar. Liquida primero sus folios.`;
    return;
  }
  if (!confirm(`¿Eliminar al boletero ${sv.name}? Sus liquidaciones anteriores se conservan con su nombre.`)) return;
  state.sellers = state.sellers.filter(x => x.id !== id);
  saveState();
  updateUI();
};
window.toggleSellerActive = function (id) {
  const sv = state.sellers.find(x => x.id === id);
  if (sv) { sv.active = !sv.active; saveState(); updateUI(); }
};
function renderSellers() {
  const box = document.getElementById('sellersList');
  if (!box) return;
  if (!state.sellers.length) { box.innerHTML = '<p class="muted">Aún no hay vendedores dados de alta.</p>'; return; }
  box.innerHTML = state.sellers.map(x => {
    const enPoder = state.consignments.filter(c => c.sellerId === x.id && c.status === 'EN_PODER').reduce((a, c) => a + c.cards, 0);
    return `<div class="seller-row"><span><strong>${escHtml(x.name)}</strong>${x.phone ? ` · ${escHtml(x.phone)}` : ''}${enPoder ? ` · tiene ${enPoder} folios en su poder` : ''}</span><button type="button" class="btn btn-danger" onclick="deleteSeller(${x.id})">Eliminar</button></div>`;
  }).join('');
}
function renderVendorOptions() {
  const sel = document.getElementById('vendorSelect');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">Taquilla Principal (venta directa, se cobra ahora)</option>' +
    state.sellers.filter(x => x.active).map(x => `<option value="${x.id}">${escHtml(x.name)} (entrega en consignación)</option>`).join('');
  sel.value = cur;
}
function soldCardsOf(c) { return (c.soldRanges || []).reduce((a, r) => a + (r.end - r.start + 1), 0); }
function renderConsignments() {
  const tbody = document.getElementById('consignmentsTableBody');
  if (!tbody) return;
  if (!state.consignments.length) { tbody.innerHTML = '<tr><td colspan="7" class="empty">Sin entregas en esta corrida.</td></tr>'; return; }
  tbody.innerHTML = state.consignments.map(c => `
    <tr>
      <td>${escHtml(c.sellerName)}</td>
      <td>${CARD_TYPES[c.type].label}</td>
      <td>${escHtml(c.serie)}${String(c.start).padStart(4, '0')} - ${escHtml(c.serie)}${String(c.end).padStart(4, '0')}</td>
      <td>${c.cards}</td>
      <td>${c.status === 'LIQUIDADO' ? c.soldCards : soldCardsOf(c)}</td>
      <td>${c.status === 'LIQUIDADO' ? `Liquidado · devueltos ${c.returned}` : 'En poder del vendedor'}</td>
      <td>${c.status === 'EN_PODER' && !state.salesLocked ? `<button type="button" class="btn btn-gold" onclick="selectConsignment(${c.id})">Liquidar</button>` : ''}</td>
    </tr>`).join('');
}
window.selectConsignment = function (id) {
  state.liqConsignmentId = id;
  renderLiqPanel();
};
window.removeSoldRange = function (idx) {
  const c = state.consignments.find(x => x.id === state.liqConsignmentId);
  if (c) { c.soldRanges.splice(idx, 1); saveState(); renderLiqPanel(); renderConsignments(); }
};
function renderLiqPanel() {
  const panel = document.getElementById('liqPanel');
  if (!panel) return;
  const c = state.consignments.find(x => x.id === state.liqConsignmentId && x.status === 'EN_PODER');
  if (!c) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');
  document.getElementById('liqTitle').textContent = `${c.sellerName} · ${CARD_TYPES[c.type].label} · ${c.serie}${String(c.start).padStart(4, '0')} al ${c.serie}${String(c.end).padStart(4, '0')}`;
  const vendidos = soldCardsOf(c);
  document.getElementById('liqSoldList').innerHTML =
    (c.soldRanges.length ? c.soldRanges.map((r, i) => `<div class="seller-row"><span>Vendido: ${c.serie}${String(r.start).padStart(4, '0')} al ${c.serie}${String(r.end).padStart(4, '0')} (${r.end - r.start + 1} cartones)</span><button type="button" class="btn btn-outline" onclick="removeSoldRange(${i})">Quitar</button></div>`).join('') : '<p class="muted">Aún no registras folios vendidos de esta entrega.</p>') +
    `<p class="auto-status">Vendidos: ${vendidos} de ${c.cards} · Se devolverán ${c.cards - vendidos} al cerrar la liquidación.</p>`;
}
function addSoldRange() {
  const msg = document.getElementById('liqMsg');
  const c = state.consignments.find(x => x.id === state.liqConsignmentId && x.status === 'EN_PODER');
  if (!c) return;
  const start = parseInt(document.getElementById('liqSoldStart').value, 10);
  const end = parseInt(document.getElementById('liqSoldEnd').value, 10);
  if (!start || !end || end < start) { msg.textContent = 'Verifica el rango vendido.'; return; }
  if (start < c.start || end > c.end) { msg.textContent = `Ese rango no está dentro de lo entregado (${c.start} al ${c.end}).`; return; }
  if (c.soldRanges.some(r => !(end < r.start || start > r.end))) { msg.textContent = 'Ese rango se traslapa con otra venta ya registrada de esta entrega.'; return; }
  if (state.physicalLots.some(l => l.serie === c.serie && !(end < l.start || start > l.end))) { msg.textContent = 'Ese rango se traslapa con un lote ya vendido en taquilla.'; return; }
  c.soldRanges.push({ start, end });
  c.soldRanges.sort((a, b) => a.start - b.start);
  msg.textContent = 'Venta registrada dentro de la entrega.';
  saveState();
  renderLiqPanel();
  renderConsignments();
}
function closeConsignment() {
  const c = state.consignments.find(x => x.id === state.liqConsignmentId && x.status === 'EN_PODER');
  if (!c) return;
  const typeObj = CARD_TYPES[c.type];
  const perCard = typeObj.price / typeObj.cardsPerUnit;
  c.soldRanges.forEach((r, i) => {
    const cards = r.end - r.start + 1;
    state.physicalLots.push({ id: Date.now() + i + 1, vendor: c.sellerName, type: c.type, serie: c.serie, start: r.start, end: r.end, cards, amount: cards * perCard });
  });
  c.soldCards = soldCardsOf(c);
  c.returned = c.cards - c.soldCards;
  c.status = 'LIQUIDADO';
  state.liqConsignmentId = null;
  document.getElementById('taquillaMsg').textContent = `Liquidación cerrada de ${c.sellerName}: ${c.soldCards} vendidos (entraron a la corrida) y ${c.returned} devueltos (no entraron).`;
  saveState();
  updateUI();
}

function renderLotsTable() {
  const tbody = document.getElementById('lotsTableBody');
  if (state.physicalLots.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty">Sin lotes registrados en esta corrida.</td></tr>';
    return;
  }
  tbody.innerHTML = state.physicalLots.map(lot => `
    <tr>
      <td>${escHtml(lot.vendor)}</td>
      <td>${CARD_TYPES[lot.type].label}</td>
      <td>${escHtml(lot.serie)}${String(lot.start).padStart(4, '0')} - ${escHtml(lot.serie)}${String(lot.end).padStart(4, '0')}</td>
      <td>${lot.cards}</td>
      <td>${formatMoney(lot.amount)}</td>
      <td>${state.salesLocked ? '' : `<button type="button" class="btn btn-outline" onclick="removeLot(${lot.id})">X</button>`}</td>
    </tr>
  `).join('');
}

window.removeLot = function(id) {
  state.physicalLots = state.physicalLots.filter(l => l.id !== id);
  updateUI();
};

function boardRowsHTML(cellClass) {
  const drawnSet = new Set(state.drawnBalls);
  let html = '';
  for (const L of ['B', 'I', 'N', 'G', 'O']) {
    html += `<div class="board-row"><div class="board-letter ballbg-${L}">${L}</div><div class="board-cells">`;
    for (let k = 1; k <= 15; k++) {
      const n = 'BINGO'.indexOf(L) * 15 + k;
      html += drawnSet.has(n)
        ? `<div class="${cellClass} drawn ballbg-${L}">${n}</div>`
        : `<div class="${cellClass}">${n}</div>`;
    }
    html += '</div></div>';
  }
  return html;
}
const btnHideWinnerEl = document.getElementById('btnHideWinner');
if (btnHideWinnerEl) {
  btnHideWinnerEl.addEventListener('click', () => {
    state.lastWinner = null;
    saveState();
    sendPantallaEvent({ type: 'winner-clear' });
    btnHideWinnerEl.classList.add('hidden');
    document.getElementById('validationResult').innerHTML = 'Ganador retirado de la pantalla.';
  });
}

function renderMasterBoard() {
  const board = document.getElementById('masterBoard');
  if (board) board.innerHTML = boardRowsHTML('board-cell');
}


/* ================= BANCO DE CARTONES =================
   La matriz de un carton fisico depende SOLO de su folio, su color, su
   serie y la clave del banco: el carton impreso es el mismo en todas
   las corridas y el validador lo reconoce siempre. */
function bankSeed(type, serie, folioNum) {
  return `BANCO|${state.config.bankSalt}|${type}|${(serie || '').toUpperCase()}|${String(folioNum).padStart(4, '0')}`;
}
function generateBankMatrix(type, serie, folioNum) {
  return generateCardMatrix(bankSeed(type, serie, folioNum));
}
function cardVerifyCode(type, serie, folioNum) {
  const seed = bankSeed(type, serie, folioNum) + '|CODIGO';
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  let h = hash >>> 0;
  for (let i = 0; i < 4; i++) {
    code += alphabet[h % alphabet.length];
    h = (Math.imul(h ^ (h >>> 13), 16777619) >>> 0);
  }
  return code;
}
function renderPrintableCard(type, serie, folioNum) {
  const matrix = generateBankMatrix(type, serie, folioNum);
  const folioLabel = `${(serie || '').toUpperCase()}${String(folioNum).padStart(4, '0')}`;
  const code = cardVerifyCode(type, serie, folioNum);
  const headers = ['B', 'I', 'N', 'G', 'O'];
  let cells = '';
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      const val = matrix[r][c];
      cells += val === 'FREE'
        ? `<div class="ticket-cell free"><span>BOLA DE</span><span>ORO</span><span class="folio-tag">${folioLabel}</span></div>`
        : `<div class="ticket-cell">${val}</div>`;
    }
  }
  return `
    <div class="bingo-ticket ${type} printable">
      <div class="ticket-header">${headers.map(h => `<span>${h}</span>`).join('')}</div>
      <div class="ticket-grid">${cells}</div>
      <div class="ticket-footer">
        <span class="ticket-brand">BOLA DE ORO BINGO</span>
        <span class="ticket-folio">FOLIO ${folioLabel}</span>
        <span class="ticket-code">Cód. ${code}</span>
      </div>
    </div>`;
}


/* ============ Cartones como IMAGEN PNG fija (orden de Luis, v2.2) ============
   El HTML de impresion se movia segun el navegador; la imagen no: cada
   carton se dibuja en un canvas con el diseno de los reales y se entrega
   en PNG dentro de un ZIP por tanda. El diseno queda congelado. */
const CARD_COLORS = { ROJO: '#b3352c', VERDE: '#1e7a46', NEGRO15: '#26262a', NEGRO20: '#26262a' };
function rr(x, a, b, w, h, r) {
  x.beginPath();
  x.moveTo(a + r, b);
  x.arcTo(a + w, b, a + w, b + h, r);
  x.arcTo(a + w, b + h, a, b + h, r);
  x.arcTo(a, b + h, a, b, r);
  x.arcTo(a, b, a + w, b, r);
  x.closePath();
}
function drawCardPNG(type, serie, folioNum) {
  const color = CARD_COLORS[type];
  const matrix = generateBankMatrix(type, serie, folioNum);
  const folioLabel = `${(serie || '').toUpperCase()}${String(folioNum).padStart(4, '0')}`;
  const code = cardVerifyCode(type, serie, folioNum);
  const W = 1000, H = 1240;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
  x.fillStyle = color; rr(x, 0, 0, W, H, 30); x.fill();
  const pad = 38, gap = 6, gridW = W - pad * 2, cell = (gridW - gap * 4) / 5, headH = 172;
  x.fillStyle = '#ffffff'; x.font = '900 120px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  'BINGO'.split('').forEach((L, i) => x.fillText(L, pad + (cell + gap) * i + cell / 2, headH / 2 + 14));
  const gy = headH + 8;
  for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
    x.fillStyle = '#ffffff';
    x.fillRect(pad + (cell + gap) * c, gy + (cell + gap) * r, cell, cell);
  }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
    const val = matrix[r][c];
    const cx = pad + (cell + gap) * c + cell / 2, cy = gy + (cell + gap) * r + cell / 2;
    if (val === 'FREE') {
      x.fillStyle = '#96771f'; x.font = '800 35px Arial, sans-serif';
      x.fillText('BOLA DE', cx, cy - 48);
      x.fillText('ORO', cx, cy - 8);
      x.fillStyle = color; x.font = '800 45px Arial, sans-serif';
      x.fillText(folioLabel, cx, cy + 42);
    } else {
      x.fillStyle = color; x.font = '800 94px Arial, sans-serif';
      x.fillText(String(val), cx, cy + 5);
    }
  }
  const fy = gy + (cell + gap) * 5 + 40;
  x.fillStyle = '#ffffff'; x.font = '700 27px Arial, sans-serif';
  x.textAlign = 'left'; x.fillText('BOLA DE ORO BINGO', pad, fy);
  x.textAlign = 'center'; x.font = '800 34px Arial, sans-serif';
  x.fillText(`FOLIO ${folioLabel}`, W / 2, fy);
  x.textAlign = 'right'; x.font = '700 33px Arial, sans-serif';
  x.fillText(`Cod. ${code}`, W - pad, fy);
  return cv;
}
const CRC_TABLE = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
  return t;
})();
function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function buildZipStored(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  const u16 = (v) => [v & 255, (v >> 8) & 255];
  const u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.bytes), size = f.bytes.length;
    const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0)]);
    parts.push(local, name, f.bytes);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), name);
    offset += local.length + name.length + size;
  }
  let cdSize = 0; central.forEach(p => { cdSize += p.length; });
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), ...u16(0)]);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
let generatingImages = false;
async function downloadCardImages(type, from, to, advance) {
  if (generatingImages) return;
  generatingImages = true;
  const msg = document.getElementById('bankMsg');
  const serie = (state.config.bankSerie || '').toUpperCase();
  const slug = type.toLowerCase();
  const files = [];
  try {
    for (let f = from; f <= to; f++) {
      const cv = drawCardPNG(type, serie, f);
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      if (!blob) throw new Error('sin imagen');
      files.push({ name: `carton-${slug}-${String(f).padStart(4, '0')}.png`, bytes: new Uint8Array(await blob.arrayBuffer()) });
      if (f % 25 === 0 || f === to) {
        msg.textContent = `Generando imagenes fijas... ${f - from + 1} de ${to - from + 1}`;
        await new Promise(r => setTimeout(r, 0));
      }
    }
    const zip = buildZipStored(files);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(zip);
    a.download = `cartones-${slug}-${String(from).padStart(4, '0')}-${String(to).padStart(4, '0')}.zip`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    if (advance) {
      if ((state.bankSerieTracked || '') !== serie) { state.bankPrinted = { ROJO: 0, VERDE: 0, NEGRO15: 0, NEGRO20: 0 }; state.bankPackages = []; state.bankSerieTracked = serie; }
      if (!state.bankPrinted) state.bankPrinted = { ROJO: 0, VERDE: 0, NEGRO15: 0, NEGRO20: 0 };
      state.bankPrinted[type] = Math.max(state.bankPrinted[type] || 0, to);
      if (!Array.isArray(state.bankPackages)) state.bankPackages = [];
      state.bankPackages.push({ type, from, to, ts: Date.now(), serie });
      saveState(); renderBankStatus();
    }
    msg.textContent = `Listo: ZIP con ${files.length} cartones en PNG fijo (${CARD_TYPES[type].label}, folios ${String(from).padStart(4, '0')} al ${String(to).padStart(4, '0')}). Cada carton es una imagen: el diseno ya no se mueve al imprimir ni al mandar a imprenta.`;
  } catch (err) {
    msg.textContent = 'No se pudieron generar las imagenes en este navegador. Prueba en Chrome actualizado.';
  }
  generatingImages = false;
}

const BANK_CHUNK = 400;
function bankSerieNow() { return (state.config.bankSerie || '').toUpperCase(); }
function bankPrintedFor(t) {
  if ((state.bankSerieTracked || '') !== bankSerieNow()) return 0;
  return (state.bankPrinted && state.bankPrinted[t]) || 0;
}
function resetBankProduction(t) {
  const serie = bankSerieNow();
  if (!confirm(`Reiniciar la produccion de ${CARD_TYPES[t].label}? El siguiente paquete volvera al folio 0001 de esta serie. Los ZIP ya descargados no se borran de tu computadora.`)) return;
  if ((state.bankSerieTracked || '') !== serie) { state.bankPrinted = { ROJO: 0, VERDE: 0, NEGRO15: 0, NEGRO20: 0 }; state.bankPackages = []; state.bankSerieTracked = serie; }
  if (!state.bankPrinted) state.bankPrinted = { ROJO: 0, VERDE: 0, NEGRO15: 0, NEGRO20: 0 };
  state.bankPrinted[t] = 0;
  state.bankPackages = (state.bankPackages || []).filter(p => !(p.type === t && (p.serie || '') === serie));
  saveState(); renderBankStatus();
  document.getElementById('bankMsg').textContent = `Produccion de ${CARD_TYPES[t].label} reiniciada: el siguiente paquete empieza en el folio 0001.`;
}
function renderBankStatus() {
  const list = document.getElementById('bankStatusList');
  if (!list) return;
  const serie = bankSerieNow();
  const size = state.config.bankSize;
  const pack = state.config.bankPackSize || 400;
  const folioTxt = (n) => `${serie}${String(n).padStart(4, '0')}`;
  const packSel = document.getElementById('bankPackSize');
  if (packSel && packSel.value !== String(pack)) packSel.value = String(pack);
  let html = Object.keys(CARD_TYPES).map(t => {
    const printed = bankPrintedFor(t);
    let action;
    if (printed >= size) {
      action = `<span class="muted">Banco completo: los ${size} folios ya tienen su paquete.</span>`;
    } else {
      const from = printed + 1, to = Math.min(size, printed + pack);
      action = `<button type="button" class="btn btn-gold" data-next-type="${t}">Crear paquete siguiente: ${folioTxt(from)}&ndash;${folioTxt(to)}</button>`;
    }
    const prog = printed > 0 ? `Creados hasta el ${folioTxt(printed)} de ${folioTxt(size)}` : `Sin paquetes creados: ${folioTxt(size)} folios listos`;
    return `<div class="bank-row"><span class="bank-dot dot-${t}"></span><div class="bank-row-info"><strong>${CARD_TYPES[t].label}</strong><span>${prog}</span></div><div class="bank-row-btns">${action}<button type="button" class="btn btn-outline" data-reset-type="${t}">Reiniciar</button></div></div>`;
  }).join('');
  const pkgs = (Array.isArray(state.bankPackages) ? state.bankPackages : []).filter(p => (p.serie || '') === serie).slice().reverse();
  if (pkgs.length) {
    html += `<h3 style="margin:1rem 0 0.5rem">Producci&oacute;n guardada</h3>` + pkgs.map(p => {
      const d = new Date(p.ts);
      const fecha = d.toLocaleDateString('es-MX', { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
      return `<div class="bank-row"><div class="bank-row-info"><strong>${CARD_TYPES[p.type].label}</strong><span>Paquete ${folioTxt(p.from)}&ndash;${folioTxt(p.to)} &middot; ${fecha}</span></div><div class="bank-row-btns"><button type="button" class="btn btn-outline" data-redl-type="${p.type}" data-from="${p.from}" data-to="${p.to}">Re-descargar ZIP</button></div></div>`;
    }).join('');
  }
  list.innerHTML = html;
}
function openPrintSheet(type, from, to) {
  const serie = (state.config.bankSerie || '').toUpperCase();
  from = parseInt(from, 10) || 1;
  to = parseInt(to, 10) || state.config.bankSize;
  const msg = document.getElementById('bankMsg');
  if (to < from || from < 1) { msg.textContent = 'Revisa el rango a imprimir.'; return; }
  if (to > state.config.bankSize) { msg.textContent = `El banco solo tiene ${state.config.bankSize} folios por color. Crea más con el botón de crear folios.`; return; }
  if (to - from + 1 > BANK_CHUNK) { msg.textContent = 'Imprime en tandas de máximo 400 cartones para no saturar el navegador.'; return; }

  let cards = '';
  for (let f = from; f <= to; f++) cards += renderPrintableCard(type, serie, f);
  const typeLabel = CARD_TYPES[type].label;
  const win = window.open('', '_blank');
  if (!win) { msg.textContent = 'Tu navegador bloqueó la ventana de impresión. Permite ventanas emergentes para este sitio.'; return; }
  win.document.write(`<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8" />
<title>Banco de cartones ${typeLabel} — Bola de Oro Bingo</title>
<style>
  @page { size: letter; margin: 10mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: 'Segoe UI', Arial, sans-serif; margin: 0; color: #23211c; }
  .sheet-head { text-align: center; margin-bottom: 8px; }
  .sheet-head h1 { font-size: 15px; margin: 0; letter-spacing: 1px; }
  .sheet-head p { margin: 2px 0 0; font-size: 11px; color: #555; }
  .sheet { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .bingo-ticket { background: var(--ticket); border-radius: 6px; padding: 9px 9px 7px; page-break-inside: avoid; box-shadow: 0 1px 4px rgba(0,0,0,0.25); }
  .bingo-ticket.ROJO { --ticket: #b3352c; } .bingo-ticket.VERDE { --ticket: #1e7a46; }
  .bingo-ticket.NEGRO15, .bingo-ticket.NEGRO20 { --ticket: #26262a; }
  .ticket-header { display: grid; grid-template-columns: repeat(5, 1fr); text-align: center; font-weight: 900; font-size: 31px; color: #fff; padding: 0 4px 7px; letter-spacing: 2px; text-shadow: 0 2px 0 rgba(0,0,0,0.18); font-family: Arial, sans-serif; }
  .ticket-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 2px; background: var(--ticket); border: 2px solid var(--ticket); }
  .ticket-cell { background: #fff; aspect-ratio: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; font-weight: 800; font-size: 21px; color: var(--ticket); font-family: Arial, sans-serif; }
  .ticket-cell.free { font-size: 9.5px; color: #96771f; letter-spacing: 0.4px; text-align: center; line-height: 1.15; padding: 2px; }
  .ticket-cell .folio-tag { font-size: 11px; font-weight: 800; color: var(--ticket); margin-top: 1px; }
  .ticket-footer { display: flex; justify-content: space-between; align-items: center; padding: 7px 4px 1px; font-size: 10px; color: #fff; }
  .ticket-brand { font-weight: 700; letter-spacing: 1px; }
  .ticket-folio { font-weight: 800; font-size: 13px; }
  .ticket-code { font-weight: 700; opacity: 0.85; }
  @media print { .sheet-head { display: none; } }
</style></head>
<body>
  <div class="sheet-head"><h1>BOLA DE ORO BINGO — ${typeLabel}</h1><p>Serie ${serie} · Folios ${String(from).padStart(4, '0')} al ${String(to).padStart(4, '0')} · En el diálogo elige «Guardar como PDF» o imprime directo. Esta franja no sale en la impresión.</p></div>
  <div class="sheet">${cards}</div>
  <script>window.onload = function() { setTimeout(function() { window.print(); }, 350); };<\/script>
</body></html>`);
  win.document.close();
  msg.textContent = `Hoja generada: ${to - from + 1} cartones ${typeLabel} (serie ${serie}, folios ${from}–${to}).`;
}

/* ================= TOMBOLA =================
   Esfera de cristal con las 75 bolas mezclandose en vivo (canvas).
   Al sacar bola: la tombola gira fuerte, la bola elegida sale por el
   canal de recorrido frente al usuario y llega al pedestal en grande. */
const tombola = {
  balls: [],
  raf: null,
  ctx: null,
  agitation: 1,       // 1 = mezcla normal, sube al sortear
  animating: false,
  exiting: null,
  exitedBall: null,
  marked: null,
  exitAnim: null,
  onExited: null,
  fanAngle: 0,
  use3D: false,
  W: 340, H: 340, CX: 170, CY: 165, R: 148, BALL_R: 13.5
};

function tombolaInit() {
  const canvas = document.getElementById(IS_PANTALLA ? 'pTombolaCanvas' : 'tombolaCanvas');
  if (!canvas || !canvas.getContext) return;
  const logicalSize = canvas.width;
  const DPR = 2;
  canvas.width = logicalSize * DPR; canvas.height = logicalSize * DPR;
  tombola.W = logicalSize; tombola.H = logicalSize;
  tombola.CX = tombola.W / 2; tombola.CY = tombola.H / 2 - 5;
  tombola.R = tombola.W / 2 - 22;
  tombola.BALL_R = tombola.W > 400 ? 17 : 13.5;
  try { tombola.ctx = canvas.getContext('2d'); } catch (e) { tombola.ctx = null; }
  if (!tombola.ctx) return;
  if (tombola.ctx.setTransform) tombola.ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

  tombola.balls = [];
  for (let n = 1; n <= 75; n++) {
    const ang = Math.random() * Math.PI * 2;
    const dist = Math.random() * (tombola.R - tombola.BALL_R - 6);
    tombola.balls.push({
      n,
      x: tombola.CX + Math.cos(ang) * dist,
      y: tombola.CY + Math.sin(ang) * dist,
      vx: (Math.random() - 0.5) * 2.4,
      vy: (Math.random() - 0.5) * 2.4,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.06
    });
  }
  const step = () => {
    tombolaStep();
    tombola.raf = requestAnimationFrame(step);
  };
  tombola.raf = requestAnimationFrame(step);
  tryEnable3D();
}

function updateSceneBadge() {
  document.querySelectorAll('.scene-badge').forEach(b => {
    if (tombola.use3D) { b.textContent = 'JAULA 3D'; b.classList.add('on'); b.title = 'Escena 3D activa'; }
    else if (window.__tombola3DError) { b.textContent = '2D'; b.title = 'La 3D no cargo: ' + window.__tombola3DError; }
  });
}
function tryEnable3D() {
  if (tombola.use3D || !window.Tombola3D) return;
  const canvas2d = document.getElementById(IS_PANTALLA ? 'pTombolaCanvas' : 'tombolaCanvas');
  if (!canvas2d) return;
  try {
    const handle = window.Tombola3D.attach(canvas2d, tombola, {
      isDrawn: (n) => state.drawnBalls.includes(n),
      channelEl: document.getElementById(IS_PANTALLA ? 'pChannelTrack' : 'channelTrack')
    });
    if (handle) {
      tombola.use3D = true;
      // El canvas 2D lo oculta la propia escena al medirse (fit): si se
      // oculta aqui, la escena nunca puede medir su tamano y el riel
      // no se construye (ese era el fallo de la v3.2).
    } else if (!window.__tombola3DError) {
      window.__tombola3DError = 'WebGL no disponible en este navegador';
    }
  } catch (e) {
    window.__tombola3DError = 'Error 3D: ' + (e && e.message ? e.message : e);
  }
  updateSceneBadge();
}
window.addEventListener('tombola3d-ready', tryEnable3D);
window.addEventListener('tombola3d-failed', updateSceneBadge);

function tombolaStep() {
  const ctx = tombola.ctx;
  if (!ctx) return;
  const panel = document.getElementById('tab-cabina');
  if (!IS_PANTALLA && (!panel || !panel.classList.contains('active'))) return; // solo gira en su pestana

  const { CX, CY, R, BALL_R } = tombola;
  const drawnSet = new Set(state.drawnBalls);
  const speed = tombola.agitation;

  tombola.fanAngle += 0.22 * speed;
  const jetWidth = R * 0.42;
  for (const b of tombola.balls) {
    const dxC = b.x - CX, dyC = b.y - CY;
    // Chorro de aire del soplador: empuja hacia arriba, mas fuerte al centro
    const jet = Math.exp(-(dxC * dxC) / (2 * jetWidth * jetWidth));
    if (b.y > CY - R * 0.25) b.vy -= 0.17 * jet * speed;
    // Circulacion: el flujo gira (sube por el centro, baja por las paredes)
    const dC = Math.hypot(dxC, dyC) || 1;
    b.vx += (-dyC / dC) * 0.014 * speed;
    b.vy += (dxC / dC) * 0.014 * speed;
    // Gravedad suave y turbulencia real (no solo temblor)
    b.vy += 0.026;
    b.vx += (Math.random() - 0.5) * 0.085 * speed;
    b.vy += (Math.random() - 0.5) * 0.085 * speed;
    b.x += b.vx * speed;
    b.y += b.vy * speed;
    b.rot += (b.vx / BALL_R) * 0.85 + b.spin * speed;
    // rebote contra la pared circular de la esfera
    const dx = b.x - CX, dy = b.y - CY;
    const d = Math.hypot(dx, dy);
    const maxD = R - BALL_R;
    if (d > maxD) {
      const nx = dx / d, ny = dy / d;
      b.x = CX + nx * maxD;
      b.y = CY + ny * maxD;
      const dot = b.vx * nx + b.vy * ny;
      b.vx -= 2 * dot * nx;
      b.vy -= 2 * dot * ny;
      b.vx *= 0.94; b.vy *= 0.94;
    }
    // tope de velocidad: mezcla energica pero estable
    const v = Math.hypot(b.vx, b.vy), vmax = 5.4;
    if (v > vmax) { b.vx = b.vx / v * vmax; b.vy = b.vy / v * vmax; }
  }
  // la bola elegida es succionada hacia el puerto de salida
  if (tombola.exiting != null) {
    const eb = tombola.balls.find(b => b.n === tombola.exiting);
    if (eb) {
      const px = CX + R + 2, py = CY;
      const dx = px - eb.x, dy = py - eb.y, d = Math.hypot(dx, dy);
      if (d < 16) {
        tombola.exiting = null;
        tombola.exitAnim = { n: eb.n, t0: performance.now() };
        eb.x = px; eb.y = py; eb.vx = 0; eb.vy = 0;
      }
      else { eb.vx += (dx / d) * 0.55; eb.vy += (dy / d) * 0.55; }
    } else {
      tombola.exiting = null;
    }
  }

  if (tombola.exitAnim && performance.now() - tombola.exitAnim.t0 > 230) {
    tombola.exitedBall = tombola.exitAnim.n;
    tombola.exitAnim = null;
    const cb = tombola.onExited; tombola.onExited = null;
    if (cb) cb();
  }

  // colisiones simples entre bolas (mezcla realista)
  const bs = tombola.balls;
  for (let i = 0; i < bs.length; i++) {
    for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i], b = bs[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy, min = BALL_R * 2;
      if (d2 > 0 && d2 < min * min) {
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, push = (min - d) / 2;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const rel = rvx * nx + rvy * ny;
        if (rel < 0) {
          a.vx += rel * nx; a.vy += rel * ny;
          b.vx -= rel * nx; b.vy -= rel * ny;
        }
      }
    }
  }

  // ---- dibujo (si la escena 3D esta activa, ella dibuja el mismo estado) ----
  if (!tombola.use3D) {
  ctx.clearRect(0, 0, tombola.W, tombola.H);
  // esfera de cristal
  const glass = ctx.createRadialGradient(CX - 50, CY - 60, 30, CX, CY, R + 6);
  glass.addColorStop(0, 'rgba(235,242,255,0.10)');
  glass.addColorStop(0.55, 'rgba(215,228,248,0.05)');
  glass.addColorStop(0.85, 'rgba(170,190,220,0.10)');
  glass.addColorStop(1, 'rgba(140,160,195,0.18)');
  ctx.beginPath(); ctx.arc(CX, CY, R + 4, 0, Math.PI * 2);
  ctx.fillStyle = glass; ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.arc(CX, CY, R + 4, 0, Math.PI * 2); ctx.clip();
  const depth = ctx.createLinearGradient(0, CY + R * 0.35, 0, CY + R + 6);
  depth.addColorStop(0, 'rgba(0,0,0,0)'); depth.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = depth; ctx.fillRect(CX - R - 6, CY + R * 0.35, (R + 6) * 2, R);
  ctx.restore();
  const rim = ctx.createLinearGradient(0, CY - R, 0, CY + R);
  rim.addColorStop(0, '#f3df94'); rim.addColorStop(0.45, '#c9a227'); rim.addColorStop(0.55, '#8a6d1f'); rim.addColorStop(1, '#e9c766');
  ctx.lineWidth = 7; ctx.strokeStyle = rim;
  ctx.beginPath(); ctx.arc(CX, CY, R + 5, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.arc(CX, CY, R + 10, 0, Math.PI * 2); ctx.stroke();

  // ventilador del soplador (fondo de la esfera, detras de las bolas)
  const fanX = CX, fanY = CY + R * 0.70, fanR = R * 0.30;
  ctx.save();
  ctx.translate(fanX, fanY);
  ctx.beginPath(); ctx.arc(0, 0, fanR + 5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(120,116,104,0.20)'; ctx.fill();
  ctx.rotate(tombola.fanAngle);
  ctx.fillStyle = 'rgba(90,86,76,0.35)';
  for (let k = 0; k < 3; k++) {
    ctx.rotate((Math.PI * 2) / 3);
    ctx.beginPath();
    ctx.ellipse(fanR * 0.52, 0, fanR * 0.52, fanR * 0.24, 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(fanX, fanY, 6, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(90,86,76,0.5)'; ctx.fill();

  // bolas de colores por letra que RUEDAN: su cara gira con el movimiento
  for (const b of bs) {
    if (drawnSet.has(b.n) || b.n === tombola.exitedBall) continue;
    // sombra suave bajo cada bola
    ctx.beginPath();
    ctx.ellipse(b.x + 2, b.y + BALL_R * 0.78, BALL_R * 0.85, BALL_R * 0.34, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10,10,20,0.18)'; ctx.fill();
    const cols = BALL_COLORS[getLetterForNumber(b.n)];
    ctx.save();
    ctx.translate(b.x, b.y);
    if (tombola.exitAnim && tombola.exitAnim.n === b.n) {
      const sc = Math.max(0.12, 1 - (performance.now() - tombola.exitAnim.t0) / 230);
      ctx.scale(sc, sc);
    }
    ctx.rotate(b.rot);
    const g = ctx.createRadialGradient(-BALL_R * 0.35, -BALL_R * 0.4, BALL_R * 0.15, 0, 0, BALL_R * 1.05);
    g.addColorStop(0, cols[0]); g.addColorStop(0.45, cols[1]); g.addColorStop(0.8, cols[2]); g.addColorStop(1, cols[2]);
    ctx.beginPath(); ctx.arc(0, 0, BALL_R, 0, Math.PI * 2);
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.stroke();
    // disco blanco central con volumen (gira con la bola: rueda de verdad)
    const disc = ctx.createRadialGradient(-BALL_R * 0.2, -BALL_R * 0.25, 1, 0, 0, BALL_R * 0.62);
    disc.addColorStop(0, '#ffffff'); disc.addColorStop(0.75, '#eef0f3'); disc.addColorStop(1, '#c6ccd4');
    ctx.beginPath(); ctx.arc(0, 0, BALL_R * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = disc; ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.stroke();
    ctx.fillStyle = '#111827';
    ctx.font = `800 ${Math.max(9, BALL_R * 0.74)}px 'Segoe UI', Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(b.n), 0, 0.5);
    ctx.restore();
    // profundidad: las bolas del fondo de la pila se oscurecen un poco
    if (b.y > CY) {
      ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(8,10,24,${(((b.y - CY) / R) * 0.12).toFixed(3)})`; ctx.fill();
    }
    // brillo especular FIJO (la luz no gira con la bola): raya alargada + punto
    ctx.save();
    ctx.translate(b.x, b.y); ctx.rotate(-0.55);
    ctx.beginPath(); ctx.ellipse(-BALL_R * 0.30, -BALL_R * 0.44, BALL_R * 0.34, BALL_R * 0.15, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.30)'; ctx.fill();
    ctx.restore();
    ctx.beginPath(); ctx.arc(b.x - BALL_R * 0.36, b.y - BALL_R * 0.42, BALL_R * 0.14, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill();
    // anillo dorado pulsante: ESTA es la bola que va a salir, a la vista de todos
    if (b.n === tombola.marked || b.n === tombola.exiting) {
      const pulse = 1 + Math.sin(performance.now() / 160) * 0.12;
      ctx.beginPath(); ctx.arc(b.x, b.y, (BALL_R + 4) * pulse, 0, Math.PI * 2);
      ctx.lineWidth = 2.5; ctx.strokeStyle = '#f3df94';
      ctx.shadowColor = 'rgba(233,199,102,0.9)'; ctx.shadowBlur = 12; ctx.stroke(); ctx.shadowBlur = 0;
    }
  }

  // brillos del cristal: resplandor suave + rayas de luz en el borde
  const shine = ctx.createRadialGradient(CX - 56, CY - 82, 6, CX - 56, CY - 82, 95);
  shine.addColorStop(0, 'rgba(255,255,255,0.34)'); shine.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.beginPath(); ctx.arc(CX - 56, CY - 82, 95, 0, Math.PI * 2);
  ctx.fillStyle = shine; ctx.fill();
  ctx.beginPath(); ctx.arc(CX, CY, R - 3, -2.42, -1.62);
  ctx.lineWidth = 9; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,255,255,0.20)'; ctx.stroke();
  ctx.beginPath(); ctx.arc(CX, CY, R - 3, 0.55, 1.05);
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.stroke();
  // reflejo de ventana: banda diagonal de luz sobre el cristal
  ctx.save();
  ctx.beginPath(); ctx.arc(CX, CY, R - 2, 0, Math.PI * 2); ctx.clip();
  ctx.translate(CX - R * 0.40, CY - R * 0.50); ctx.rotate(0.5);
  const winBand = ctx.createLinearGradient(0, -80, 0, 80);
  winBand.addColorStop(0, 'rgba(255,255,255,0)');
  winBand.addColorStop(0.5, 'rgba(255,255,255,0.13)');
  winBand.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = winBand; ctx.fillRect(-26, -85, 52, 170);
  ctx.restore();
  // puerto de salida metalico con boca oscura
  const portG = ctx.createRadialGradient(CX + R - 2, CY - 4, 2, CX + R + 2, CY, 16);
  portG.addColorStop(0, '#f8fafc'); portG.addColorStop(0.6, '#9aa3ad'); portG.addColorStop(1, '#4b5563');
  ctx.beginPath(); ctx.arc(CX + R + 2, CY, 15, 0, Math.PI * 2);
  ctx.fillStyle = portG; ctx.fill();
  ctx.lineWidth = 2.5; ctx.strokeStyle = '#8a6d1f'; ctx.stroke();
  ctx.beginPath(); ctx.arc(CX + R + 2, CY, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = '#101318'; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.stroke();
  }
}

const pantallaChannel = ('BroadcastChannel' in window) ? new BroadcastChannel('bolaDeOroPantalla') : null;
window.__bolaDeOroSnapshot = function () {
  try { return JSON.parse(JSON.stringify(state)); } catch (e) { return null; }
};
let pantallaSeenAt = 0;
let pantallaAudioReady = false;
function isPantallaConnected() { return Date.now() - pantallaSeenAt < 7000; }
function panelShouldSpeak() { return !(isPantallaConnected() && pantallaAudioReady); }
function sendPantallaEvent(obj) {
  const payload = { ...obj, t: Date.now() };
  if (pantallaChannel) pantallaChannel.postMessage(payload);
  try { localStorage.setItem('bolaDeOroEvento', JSON.stringify(payload)); } catch (e) { /* sin almacenamiento */ }
}

function pickNextBallNumber() {
  const drawnSet = new Set(state.drawnBalls);
  const remaining = [];
  for (let n = 1; n <= 75; n++) {
    if (!drawnSet.has(n)) remaining.push(n);
  }
  const randomBuf = new Uint32Array(1);
  const limit = Math.floor(4294967296 / remaining.length) * remaining.length;
  do { crypto.getRandomValues(randomBuf); } while (randomBuf[0] >= limit);
  return remaining[randomBuf[0] % remaining.length];
}

function speakText(text) {
  if (!state.voiceOn) return;
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance !== 'function') return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
    const es = voices.find(v => (v.lang || '').toLowerCase().startsWith('es-mx'))
      || voices.find(v => (v.lang || '').toLowerCase().startsWith('es'));
    if (es) u.voice = es;
    u.lang = es ? es.lang : 'es-MX';
    u.volume = Math.min(1, Math.max(0, state.voiceVolume ?? 0.8));
    u.rate = Math.min(1.5, Math.max(0.6, state.voiceRate ?? 1));
    u.pitch = 1.05;
    window.speechSynthesis.speak(u);
  } catch (e) { /* voz no disponible en este navegador */ }
}
const LETTER_NAMES = { B: 'Be', I: 'I', N: 'Ene', G: 'Ge', O: 'O' };
function speakBall(n) {
  speakText(`${LETTER_NAMES[getLetterForNumber(n)]} ${n}`);
}

function commitDraw(picked) {
  state.drawnBalls.push(picked);
  const label = `${getLetterForNumber(picked)}-${picked}`;
  setBallFace(document.getElementById('currentBall'), picked);
  document.getElementById('virtualCurrentBall').textContent = label;
  setBallFace(document.getElementById('podiumBall'), picked);

  const recent = state.drawnBalls.slice(-5).reverse();
  document.getElementById('recentBallsList').innerHTML = recent
    .map(b => `<span class="mini-ball ballchip-${getLetterForNumber(b)}">${getLetterForNumber(b)}-${b}</span>`)
    .join('');

  updateUI();
  sendPantallaEvent({ type: 'draw-commit', label });
  if (panelShouldSpeak()) speakBall(picked);
}

function drawNextBall(onDone) {
  if (tombola.animating) return;
  if (!state.salesLocked) {
    state.salesLocked = true;
    document.getElementById('cabinaStatusText').textContent = 'Venta cerrada · Sorteo en curso.';
  }
  if (state.drawnBalls.length >= 75) return;

  const picked = pickNextBallNumber();
  const label = `${getLetterForNumber(picked)}-${picked}`;
  const track = document.getElementById('channelTrack');
  const travel = document.getElementById('travelBall');
  const podium = document.getElementById('podiumBall');
  const status = document.getElementById('tombolaStatus');
  const btn = document.getElementById('btnDrawBall');

  // Sin motor de animacion disponible: registro directo (respaldo)
  if (!track || !travel || typeof travel.animate !== 'function') {
    commitDraw(picked);
    if (typeof onDone === 'function') onDone();
    return;
  }

  const spinMs = Math.round(DRAW_SPIN_MS * (state.speedFactor || 1));
  const travelMs = Math.round(DRAW_TRAVEL_MS * (state.speedFactor || 1));
  tombola.animating = true;
  tombola.marked = picked;
  tombola.exiting = null;
  tombola.exitedBall = null;
  btn.disabled = true;
  status.textContent = 'La tómbola está girando…';
  tombola.agitation = 3.2;
  sendPantallaEvent({ type: 'draw-start', label, spinMs, travelMs });

  // Fase 1: giro fuerte con la bola ELEGIDA marcada en dorado dentro de la
  // esfera: el publico la sigue con la vista. Todavia NO sale.
  setTimeout(() => {
    status.textContent = `La bola ${label} va a la salida…`;
    tombola.agitation = 1.6;
    tombola.exiting = picked;
    tombola.marked = null;
    tombola.onExited = startChannel;
    // Respaldo: si la succion tardara demasiado, la salida se fuerza
    setTimeout(() => {
      if (tombola.onExited) {
        const cb = tombola.onExited; tombola.onExited = null;
        tombola.exiting = null; tombola.exitAnim = null; tombola.exitedBall = picked;
        cb();
      }
    }, 2600);
  }, spinMs);

  // Fase 2: SOLO cuando la bola ya entro en la boca de salida, la MISMA
  // bola aparece en la boca del canal y lo recorre frente al usuario
  function startChannel() {
    status.textContent = `La bola ${label} salió de la tómbola y viene por el canal…`;
    if (tombola.use3D && window.Tombola3D && window.Tombola3D.playTravel(picked, travelMs, finishDraw)) return;
    const travelDist = Math.max(60, track.clientWidth - 64);
    setBallFace(travel, picked);
    travel.style.opacity = '1';
    const roll = travel.animate([
      { transform: 'translate(0, 0) rotate(0deg) scale(0.55)', opacity: '0.35' },
      { transform: `translate(${travelDist * 0.18}px, -2px) rotate(160deg) scale(1)`, opacity: '1', offset: 0.18 },
      { transform: `translate(${travelDist * 0.55}px, -6px) rotate(500deg)`, offset: 0.55 },
      { transform: `translate(${travelDist * 0.82}px, 0px) rotate(740deg)`, offset: 0.82 },
      { transform: `translate(${travelDist}px, -3px) rotate(900deg)` }
    ], { duration: travelMs, easing: 'cubic-bezier(.25,.7,.35,1)' });

    roll.onfinish = finishDraw;
  }
  function finishDraw() {
      // Fase 3: la bola se muestra en grande en el pedestal
      travel.style.opacity = '0';
      setBallFace(podium, picked);
      podium.animate([
        { transform: 'scale(0.4)', opacity: '0.3' },
        { transform: 'scale(1.12)', opacity: '1', offset: 0.6 },
        { transform: 'scale(1)', opacity: '1' }
      ], { duration: 450, easing: 'ease-out' });
      status.textContent = `Bola cantada: ${label} (bola #${state.drawnBalls.length + 1} de 75).`;
      tombola.agitation = 1;
      commitDraw(picked);
      tombola.animating = false;
      btn.disabled = autoDraw.mode === 'running';
      if (typeof onDone === 'function') onDone();
  }
}

/* ============ JUEGOS INTERNOS: FIGURAS ============
   La figura se escoge o se lanza al azar; la pantalla la dibuja en un
   carton virtual SIN numeros. Sus casillas van REGALADAS en todos los
   cartones: completan el reclamo REGALO (lleno con figura regalada) y
   completar la figura con bolas cantadas paga el premio interno. */
const PATTERNS = {
  LINEA_SUPERIOR: { name: 'Línea superior', cells: [0, 1, 2, 3, 4] },
  ESQUINAS: { name: '4 esquinas', cells: [0, 4, 20, 24] },
  L: { name: 'Figura L', cells: [0, 5, 10, 15, 20, 21, 22, 23, 24] },
  O: { name: 'Figura O (marco)', cells: [0, 1, 2, 3, 4, 5, 9, 10, 14, 15, 19, 20, 21, 22, 23, 24] },
  X: { name: 'Figura X', cells: [0, 4, 6, 8, 12, 16, 18, 20, 24] },
  Y: { name: 'Figura Y', cells: [0, 4, 6, 8, 12, 17, 22] },
  T: { name: 'Figura T', cells: [0, 1, 2, 3, 4, 7, 12, 17, 22] },
  CRUZ: { name: 'Cruz (+)', cells: [2, 7, 10, 11, 12, 13, 14, 17, 22] },
  DIAMANTE: { name: 'Diamante', cells: [2, 6, 8, 10, 14, 16, 18, 22] }
};
const PARTIDAS = {
  LINEA: { name: 'Línea', claims: ['LINEA', 'LLENO'], desc: 'Línea (cualquier línea) y Cartón Lleno' },
  LINEA_SUPERIOR: { name: 'Línea Superior', claims: ['LINEA_SUPERIOR'], desc: 'Solo Línea Superior' },
  ESQUINAS: { name: 'Cuatro Esquinas', claims: ['ESQUINAS'], desc: 'Solo Cuatro Esquinas' },
  FIGURA: { name: 'Figura', claims: ['FIGURA', 'REGALO'], desc: 'La figura lanzada (y el lleno con regalo)' },
  CACHITO: { name: 'Cachito', claims: ['LLENO'], cachito: true, desc: 'El Cartón Lleno se lleva El Cachito (premio fijo)' },
  LLENO: { name: 'Cartón Lleno (Bingo)', claims: ['LLENO'], desc: 'Solo Cartón Lleno' }
};
function partidaActual() { return PARTIDAS[state.partida] || PARTIDAS.LINEA; }
function sortearBolaSecretaAcumulado() {
  const min = 24, max = Math.max(min, state.config.bolaTope || 35);
  return min + Math.floor(Math.random() * (max - min + 1));
}
function sortearIntervaloCachito() { return 3 + Math.floor(Math.random() * 2); } // 3 o 4 partidas
function resetCachitoCycle() {
  // Al actualizar la cantidad, El Cachito se suelta de nuevo: ciclo nuevo
  state.cachitoTope = 45;
  state.cachitoJuegos = 0;
  state.cachitoIntervalo = sortearIntervaloCachito();
  if (!(state.config.cachitoPremio > 0)) state.cachitoActivo = false;
}
function saveCachitoAmount() {
  const inp = document.getElementById('cachitoAmountCabina');
  const val = Math.max(0, parseFloat(inp ? inp.value : '') || 0);
  const cambio = val !== (state.config.cachitoPremio || 0);
  state.config.cachitoPremio = val;
  if (cambio) resetCachitoCycle();
  const cfgInp = document.getElementById('cfgCachitoPremio');
  if (cfgInp) cfgInp.value = val;
  saveState();
  updateUI();
  const stc = document.getElementById('cachitoAuthStatus');
  if (stc) stc.textContent = `Cantidad guardada: ${formatMoney(val)}.${cambio ? ' Ciclo nuevo: ventana desde la bola 40, tope en la bola 45.' : ''} Autorízalo con el botón cuando quieras ponerlo en juego.`;
}
function toggleAcumulado() {
  state.acumuladoActivo = !state.acumuladoActivo;
  state.acumuladoBolaSecreta = state.acumuladoActivo ? sortearBolaSecretaAcumulado() : null;
  saveState();
  updateUI();
  if (panelShouldSpeak()) speakText(state.acumuladoActivo ? 'El Acumulado quedó autorizado y en juego.' : 'El Acumulado quedó desactivado.');
}
function toggleCachito() {
  if (!state.cachitoActivo && !(state.config.cachitoPremio > 0)) { alert('Primero escribe la cantidad de El Cachito en Parámetros (pestaña 4) y guarda.'); return; }
  state.cachitoActivo = !state.cachitoActivo;
  saveState();
  updateUI();
  if (panelShouldSpeak()) speakText(state.cachitoActivo ? 'El Cachito quedó autorizado y en juego.' : 'El Cachito quedó desactivado.');
}
function setPartida(key, silent) {
  if (!PARTIDAS[key]) return;
  state.partida = key;
  saveState();
  updateUI();
  if (!silent && panelShouldSpeak()) speakText(`Partida: ${PARTIDAS[key].name}. Se juega por: ${PARTIDAS[key].desc}.`);
}

const CLAIM_NAMES = { LLENO: 'Cartón Lleno', LINEA: 'Línea', LINEA_SUPERIOR: 'Línea superior', ESQUINAS: '4 esquinas', FIGURA: 'Figura en juego', REGALO: 'Lleno con figura regalada' };
const INTERNAL_CLAIMS = ['LINEA_SUPERIOR', 'ESQUINAS', 'FIGURA', 'REGALO'];
function patternGridHTML(key, cls) {
  const on = key && PATTERNS[key] ? new Set(PATTERNS[key].cells) : new Set();
  let h = '';
  for (let i = 0; i < 25; i++) h += `<div class="pattern-cell ${on.has(i) ? 'on' : ''}"></div>`;
  return `<div class="pattern-grid ${cls || ''}">${h}</div>`;
}
function renderPatternUI() {
  const prev = document.getElementById('patternPreview');
  const st = document.getElementById('patternStatus');
  const pg = state.patternGame;
  if (prev) prev.innerHTML = patternGridHTML(pg ? pg.key : null);
  if (st) st.textContent = pg
    ? `Figura en juego: ${pg.name}. Sus casillas van REGALADAS en todos los cartones y completar la figura paga el premio del juego interno.`
    : 'Sin figura lanzada en esta corrida.';
  document.querySelectorAll('.claim-figura-option').forEach(o => {
    o.textContent = pg ? `Figura en juego (${pg.name})` : 'Figura en juego (sin figura lanzada)';
  });
}
function launchPattern(key) {
  if (key === 'RANDOM') { const ks = Object.keys(PATTERNS); key = ks[Math.floor(Math.random() * ks.length)]; }
  if (!PATTERNS[key]) return;
  if (state.drawnBalls.length > 0 && !confirm(`Ya van ${state.drawnBalls.length} bolas cantadas. Lanzar la ${PATTERNS[key].name} a mitad de la corrida?`)) return;
  state.patternGame = { key, name: PATTERNS[key].name, ts: Date.now() };
  if (state.partida !== 'FIGURA') setPartida('FIGURA', true);
  saveState(); renderPatternUI(); sendPantallaEvent({ type: 'pattern' });
  if (panelShouldSpeak()) speakText(`Juego interno. ${PATTERNS[key].name}. Las casillas de la figura van regaladas en todos los cartones.`);
}
function clearPattern() {
  state.patternGame = null;
  if (state.partida === 'FIGURA') setPartida('LINEA', true);
  saveState(); renderPatternUI(); sendPantallaEvent({ type: 'pattern' });
}

function buildTicketHTML(folioLabel, typeKey, matrix, manualMarks = []) {
  const autoDaub = document.getElementById('autoDaubToggle')?.checked ?? true;
  const drawnSet = new Set(state.drawnBalls);
  const manualSet = new Set(manualMarks);
  const headers = ['B', 'I', 'N', 'G', 'O'];

  let cellsHTML = '';
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      const val = matrix[r][c];
      if (val === 'FREE') {
        cellsHTML += `<div class="ticket-cell free marked"><span>BOLA DE</span><span>ORO</span><span class="folio-tag">${folioLabel}</span></div>`;
      } else {
        const isMarked = autoDaub ? drawnSet.has(val) : manualSet.has(val);
        cellsHTML += `<div class="ticket-cell ${isMarked ? 'marked' : ''}" data-folio="${folioLabel}" data-num="${val}">${val}</div>`;
      }
    }
  }

  return `
    <div class="bingo-ticket ${typeKey}">
      <div class="ticket-header">${headers.map(h => `<span>${h}</span>`).join('')}</div>
      <div class="ticket-grid">${cellsHTML}</div>
    </div>
  `;
}

function checkWinningPattern(matrix, drawnBalls, claimType) {
  const drawn = new Set(drawnBalls);
  const isHit = (r, c) => matrix[r][c] === 'FREE' || drawn.has(matrix[r][c]);
  const hitIdx = (i) => isHit(Math.floor(i / 5), i % 5);

  if (claimType === 'LINEA_SUPERIOR') return [0, 1, 2, 3, 4].every(hitIdx);
  if (claimType === 'ESQUINAS') return [0, 4, 20, 24].every(hitIdx);
  if (claimType === 'FIGURA') {
    const p = state.patternGame;
    return !!(p && PATTERNS[p.key] && PATTERNS[p.key].cells.every(hitIdx));
  }
  if (claimType === 'REGALO') {
    const p = state.patternGame;
    if (!p || !PATTERNS[p.key]) return false;
    const gift = new Set(PATTERNS[p.key].cells);
    for (let i = 0; i < 25; i++) { if (!gift.has(i) && !hitIdx(i)) return false; }
    return true;
  }

  if (claimType === 'LLENO') {
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (!isHit(r, c)) return false;
      }
    }
    return true;
  }

  // Línea horizontal, vertical o diagonal
  for (let i = 0; i < 5; i++) {
    if ([0, 1, 2, 3, 4].every(c => isHit(i, c))) return true;
    if ([0, 1, 2, 3, 4].every(r => isHit(r, i))) return true;
  }
  if ([0, 1, 2, 3, 4].every(i => isHit(i, i))) return true;
  if ([0, 1, 2, 3, 4].every(i => isHit(i, 4 - i))) return true;
  return false;
}

function buyVirtualCard() {
  if (state.salesLocked) {
    alert('La venta para esta corrida ya cerró.');
    return;
  }
  const typeObj = CARD_TYPES[state.selectedType];
  const countToEmit = typeObj.cardsPerUnit; // 2 si es VERDE 2x1
  const pricePerCard = typeObj.price / countToEmit;

  for (let i = 0; i < countToEmit; i++) {
    const folio = `V-${String(state.virtualCounter++).padStart(3, '0')}`;
    state.virtualCards.push({
      folio,
      type: state.selectedType,
      paidAmount: pricePerCard,
      matrix: generateCardMatrix(`CORRIDA-${state.corridaNumber}-${folio}`),
      manualMarks: []
    });
  }
  updateUI();
}

function renderVirtualCards() {
  const grid = document.getElementById('virtualCardsGrid');
  if (state.virtualCards.length === 0) {
    grid.innerHTML = '<p class="empty">Aún no has comprado cartones virtuales en esta corrida.</p>';
    return;
  }
  grid.innerHTML = state.virtualCards.map(card => {
    const hasLleno = checkWinningPattern(card.matrix, state.drawnBalls, 'LLENO');
    const hasLinea = checkWinningPattern(card.matrix, state.drawnBalls, 'LINEA');
    const hasEspecial = checkWinningPattern(card.matrix, state.drawnBalls, 'LINEA_SUPERIOR') || checkWinningPattern(card.matrix, state.drawnBalls, 'ESQUINAS') || (state.patternGame && checkWinningPattern(card.matrix, state.drawnBalls, 'FIGURA'));
    const canClaim = hasLleno || hasLinea || hasEspecial;
    return `
      <div class="virtual-card-wrapper">
        <div><strong>Folio ${card.folio}</strong> · ${CARD_TYPES[card.type].label}</div>
        ${buildTicketHTML(card.folio, card.type, card.matrix, card.manualMarks)}
        <button type="button" class="btn ${canClaim ? 'btn-gold' : 'btn-outline'}"
          ${canClaim ? '' : 'disabled'}
          onclick="claimVirtualBingo('${card.folio}', '${hasLleno ? 'LLENO' : 'LINEA'}')">
          ${hasLleno ? '¡CANTAR CARTÓN LLENO!' : canClaim ? '¡CANTAR PREMIO!' : 'Esperando patrón...'}
        </button>
      </div>
    `;
  }).join('');
}

window.claimVirtualBingo = function(folio, claimType) {
  document.querySelector('[data-tab="cabina"]').click();
  document.getElementById('validateFolioInput').value = folio;
  document.getElementById('claimType').value = claimType;
  validateFolio();
};

function validateFolio(src) {
  const T = src === 'taquilla';
  const raw = document.getElementById(T ? 'tValidateFolioInput' : 'validateFolioInput').value.trim().toUpperCase();
  const claimType = document.getElementById(T ? 'tClaimType' : 'claimType').value;
  const box = document.getElementById(T ? 'tValidationResult' : 'validationResult');
  const preview = document.getElementById(T ? 'tValidatedCardPreview' : 'validatedCardPreview');
  const btnConfirm = document.getElementById(T ? 'tBtnConfirmWinner' : 'btnConfirmWinner');
  const otherBtn = document.getElementById(T ? 'btnConfirmWinner' : 'tBtnConfirmWinner');
  if (otherBtn) otherBtn.classList.add('hidden');

  btnConfirm.classList.add('hidden');
  state.pendingWinner = null;

  if (!raw) {
    box.innerHTML = 'Escribe un número de folio.';
    return;
  }

  let foundType = null;
  let matrix = null;
  let displayFolio = raw;
  let expectedCode = null;

  if (raw.startsWith('V-')) {
    const vCard = state.virtualCards.find(c => c.folio === raw);
    if (!vCard) {
      box.innerHTML = `<span style="color:#b91c1c">Folio virtual <strong>${escHtml(raw)}</strong> no encontrado en esta corrida.</span>`;
      preview.innerHTML = '';
      return;
    }
    foundType = vCard.type;
    matrix = vCard.matrix;
  } else {
    const match = raw.match(/^([A-Z]*)0*(\d+)$/);
    if (!match) {
      box.innerHTML = 'Formato de folio inválido.';
      return;
    }
    const serie = match[1];
    const num = parseInt(match[2], 10);
    if (num > state.config.bankSize) {
      box.innerHTML = `<span style="color:#b91c1c">ALERTA: El folio <strong>${escHtml(raw)}</strong> NO existe en el banco de cartones (el banco tiene ${state.config.bankSize} folios por color). Cartón fuera del sistema.</span>`;
      preview.innerHTML = '';
      return;
    }
    const lot = state.physicalLots.find(l => l.serie === serie && num >= l.start && num <= l.end);
    if (!lot) {
      box.innerHTML = `<span style="color:#b91c1c">ALERTA: El folio <strong>${escHtml(raw)}</strong> NO está dentro de los rangos vendidos en esta corrida.</span>`;
      preview.innerHTML = '';
      return;
    }
    foundType = lot.type;
    displayFolio = `${serie}${String(num).padStart(4, '0')}`;
    matrix = generateBankMatrix(lot.type, serie, num);
    expectedCode = cardVerifyCode(lot.type, serie, num);
  }

  preview.innerHTML = buildTicketHTML(displayFolio, foundType, matrix);
  // TODOS LOS PREMIOS A LA VEZ (regla de la sala, 2026-12-16): el carton se
  // evalua contra cada patron y cobra todos los que completo y aun no cobra:
  // linea de cualquier linea, linea superior, 4 esquinas, figura y bingo
  // pueden caer juntos en el mismo carton (superior/esquinas/figura + bingo).
  // El LLENO absorbe la linea comun y el REGALO (no se duplica el lleno).
  const fin = computeCorridaFinance();
  const ballCount = state.drawnBalls.length;
  const yaCobrados = (ct) => state.paidClaims.some(p => p.folio === displayFolio && p.claimType === ct);
  let won = [];
  const winnersOf = (ct) => new Set(state.paidClaims.filter(p => p.claimType === ct).map(p => p.folio)).size;
  const addWon = (ct, amount) => {
    if (yaCobrados(ct)) return;
    const n = winnersOf(ct) + 1; // este folio mas los que ya ganaron el mismo premio
    won.push({ claimType: ct, amount: amount / n, fullAmount: amount, winners: n });
  };
  const hasLleno = checkWinningPattern(matrix, state.drawnBalls, 'LLENO');
  const hasRegalo = !hasLleno && state.patternGame ? checkWinningPattern(matrix, state.drawnBalls, 'REGALO') : false;
  if (hasLleno) addWon('LLENO', fin.premioLleno);
  if (hasRegalo) addWon('REGALO', fin.premioInterno);
  if (checkWinningPattern(matrix, state.drawnBalls, 'LINEA_SUPERIOR')) addWon('LINEA_SUPERIOR', fin.premioInterno);
  if (checkWinningPattern(matrix, state.drawnBalls, 'ESQUINAS')) addWon('ESQUINAS', fin.premioInterno);
  if (state.patternGame && checkWinningPattern(matrix, state.drawnBalls, 'FIGURA')) addWon('FIGURA', fin.premioInterno);
  if (!hasLleno && checkWinningPattern(matrix, state.drawnBalls, 'LINEA')) addWon('LINEA', fin.premioLinea);
  const partidaDef = partidaActual();
  const enJuego = (ct) => partidaDef.claims.includes(ct);
  const wonAcumulado = hasLleno && enJuego('LLENO') && state.acumuladoActivo && state.acumuladoBolaSecreta != null && ballCount <= state.acumuladoBolaSecreta; // solo con la autorizacion del admin y hasta la bola secreta sorteada al activarlo (tope 35/40)

  const wonFuera = won.filter(w => !enJuego(w.claimType));
  won = won.filter(w => enJuego(w.claimType));
  if (won.length === 0 && wonFuera.length > 0) {
    const yaLista = ['LLENO','REGALO','LINEA_SUPERIOR','ESQUINAS','FIGURA','LINEA'].filter(ct => yaCobrados(ct) && checkWinningPattern(matrix, state.drawnBalls, ct));
    box.innerHTML = `<span style="color:#b45309">Folio <strong>${displayFolio}</strong> (${CARD_TYPES[foundType].label}) sí completa <strong>${wonFuera.map(w => CLAIM_NAMES[w.claimType] || w.claimType).join(', ')}</strong>, pero en la partida <strong>${partidaDef.name}</strong> ese premio no está en juego. En esta partida se juega por: ${partidaDef.desc}.${yaLista.length ? `<br/>Además, este folio ya cobró en esta corrida: <strong>${yaLista.map(ct => CLAIM_NAMES[ct] || ct).join(', ')}</strong>.` : ''}</span>`;
    return;
  }
  if (won.length === 0) {
    const yaTiene = ['LLENO','REGALO','LINEA_SUPERIOR','ESQUINAS','FIGURA','LINEA'].filter(ct => yaCobrados(ct) && checkWinningPattern(matrix, state.drawnBalls, ct));
    box.innerHTML = yaTiene.length
      ? `<span style="color:#b45309">Folio <strong>${displayFolio}</strong> (${CARD_TYPES[foundType].label}) ya cobró en esta corrida: <strong>${yaTiene.map(ct => CLAIM_NAMES[ct] || ct).join(', ')}</strong>. No completa ningún premio nuevo con las ${ballCount} bolas cantadas.</span>${expectedCode ? `<br/>Código de verificación del cartón impreso debe ser: <strong>${expectedCode}</strong> — compáralo con el papel.` : ''}`
      : `<span style="color:#b45309">Folio <strong>${displayFolio}</strong> (${CARD_TYPES[foundType].label}) es válido, pero <strong>aún no completa ningún premio</strong> (línea, superior, esquinas, figura o lleno) con las ${ballCount} bolas cantadas.</span>${expectedCode ? `<br/>Código de verificación del cartón impreso debe ser: <strong>${expectedCode}</strong> — compáralo con el papel antes de pagar.` : ''}`;
    return;
  }

  const cachitoFijoAmount = (partidaDef.cachito && won.some(w => w.claimType === 'LLENO') && state.cachitoActivo && ballCount >= 40 && ballCount <= state.cachitoTope) ? (state.config.cachitoPremio || 0) / (winnersOf('LLENO') + 1) : 0; // El Cachito: autorizado, desde la bola 40 y hasta su tope
  const acumuladoWinners = hasLleno ? winnersOf('LLENO') + 1 : 0;
  const acumuladoWonAmount = wonAcumulado ? fin.acumuladoVivo / acumuladoWinners : 0;
  const totalPayout = won.reduce((a, w) => a + w.amount, 0) + acumuladoWonAmount + cachitoFijoAmount;
  const prizeLabel = won.map(w => CLAIM_NAMES[w.claimType] || w.claimType).join(' + ');
  const mainClaim = won[0].claimType;

  box.innerHTML = `
    <div style="color:#047857">
      <strong>¡BINGO VÁLIDO! Folio ${displayFolio}</strong> (${CARD_TYPES[foundType].label})<br/>
      ${won.map(w => w.winners > 1
        ? `Premio ${CLAIM_NAMES[w.claimType] || w.claimType}: <strong>${formatMoney(w.fullAmount)}</strong> ÷ ${w.winners} ganadores = <strong>${formatMoney(w.amount)}</strong> para este folio<br/>`
        : `Premio ${CLAIM_NAMES[w.claimType] || w.claimType}: <strong>${formatMoney(w.amount)}</strong><br/>`).join('')}
      ${won.some(w => w.winners > 1) ? `<span style="color:#b45309">Ojo: hay premios ya pagados a otros folios; con este ganador el reparto baja por cartón — ajusta la diferencia con los ganadores anteriores.</span><br/>` : ''}
      ${cachitoFijoAmount ? `<strong>¡GANÓ EL CACHITO! +${formatMoney(cachitoFijoAmount)}</strong><br/>` : ''}
      ${wonAcumulado ? `<strong>¡GANÓ EL ACUMULADO EN BOLA #${ballCount}! +${formatMoney(acumuladoWonAmount)}</strong>${acumuladoWinners > 1 ? ` (repartido entre ${acumuladoWinners} ganadores del lleno)` : ''}<br/>` : ''}
      Total a pagar: <strong>${formatMoney(totalPayout)}</strong>
      ${expectedCode ? `<br/>Código de verificación esperado: <strong>${expectedCode}</strong> — debe coincidir con el impreso en el cartón de papel.` : ''}
    </div>
  `;

  state.pendingWinner = {
    folio: displayFolio,
    type: foundType,
    claimType: mainClaim,
    claims: won.map(w => w.claimType),
    totalPayout,
    wonAcumulado,
    acumuladoAmount: acumuladoWonAmount,
    wonCachito: cachitoFijoAmount > 0,
    cachitoAmount: cachitoFijoAmount
  };
  btnConfirm.classList.remove('hidden');
  // El boleto ganador aparece EN LA PANTALLA del publico (y se canta si no hay pantalla)
  state.lastWinner = {
    key: `${displayFolio}|${state.pendingWinner.claims.join('+')}|${state.corridaNumber}`,
    label: displayFolio,
    type: foundType,
    prize: mainClaim,
    prizeLabel,
    total: totalPayout,
    wonAcumulado,
    wonCachito: cachitoFijoAmount > 0,
    shared: Math.max(0, ...won.map(w => w.winners - 1), acumuladoWinners - 1),
    matrix
  };
  saveState();
  sendPantallaEvent({ type: 'winner' });
  const bwShow = document.getElementById('btnHideWinner');
  if (bwShow) bwShow.classList.remove('hidden');
  if (panelShouldSpeak()) {
    speakText(`¡Cartón ganador! Folio ${displayFolio}. Premio de ${prizeLabel} por ${formatMoney(totalPayout)}.`);
  }
}

function confirmWinner() {
  if (!state.pendingWinner) return;
  if (autoDraw.mode !== 'off') stopAuto('Sorteo automático detenido: se registró un ganador.');
  const w = state.pendingWinner;
  state.session.premiosPagados += w.totalPayout;
  state.corridaPremiosPagados += w.totalPayout;
  (w.claims && w.claims.length ? w.claims : [w.claimType]).forEach(ct => state.paidClaims.push({ folio: w.folio, claimType: ct }));
  if (w.wonAcumulado) {
    state.acumuladoWonThisCorrida = true;
    state.config.acumuladoPool = 0; // el Acumulado empieza en ceros tras caer
    state.config.bolaTope = state.config.bolaReinicio;
    state.config.juegosSinCaer = 0;
    state.acumuladoActivo = false; // se gana una sola vez: hay que volver a autorizarlo
    state.acumuladoBolaSecreta = null;
  }
  if (w.wonCachito) {
    state.cachitoWonThisCorrida = true;
    state.cachitoActivo = false; // se gana una sola vez: hay que volver a autorizarlo
    state.cachitoTope = 45; // y su ciclo vuelve a empezar
    state.cachitoJuegos = 0;
    state.cachitoIntervalo = sortearIntervaloCachito();
  }
  alert(`Premio registrado para el folio ${w.folio} por ${formatMoney(w.totalPayout)}.`);
  document.getElementById('btnConfirmWinner').classList.add('hidden');
  const tBtnC = document.getElementById('tBtnConfirmWinner');
  if (tBtnC) tBtnC.classList.add('hidden');
  state.pendingWinner = null;
  updateUI();
}

function resetSession() {
  if (!confirm('¿Borrar el historial de corridas y el corte de caja para empezar desde cero? Se borran ventas, premios, corridas y el fondo del Acumulado. Se CONSERVAN tus parámetros, la clave del banco y los paquetes impresos.')) return;
  if (!confirm('Confirma una vez más: el historial y el corte se borran y la numeración vuelve a la corrida #1.')) return;
  if (autoDraw.mode !== 'off') stopAuto('Sorteo automático detenido: arranque desde cero.');
  state.session = { ventasTotales: 0, cartonesTotales: 0, premiosPagados: 0, utilidadCasa: 0, historial: [] };
  state.corridaNumber = 1;
  const cn = document.getElementById('corridaNumber');
  if (cn) cn.value = 1;
  state.physicalLots = [];
  state.virtualCards = [];
  state.drawnBalls = [];
  state.paidClaims = [];
  state.patternGame = null;
  state.lastWinner = null;
  state.pendingWinner = null;
  state.consignments = [];
  state.liqConsignmentId = null;
  state.corridaPremiosPagados = 0;
  state.acumuladoWonThisCorrida = false;
  state.config.acumuladoPool = 0;
  state.config.juegosSinCaer = 0;
  state.config.bolaTope = state.config.bolaReinicio;
  state.acumuladoActivo = false;
  state.acumuladoBolaSecreta = null;
  state.cachitoActivo = false;
  state.cachitoTope = 45;
  state.cachitoJuegos = 0;
  state.cachitoIntervalo = 4;
  state.salesLocked = false;
  tombola.marked = null; tombola.exiting = null; tombola.exitAnim = null; tombola.onExited = null; tombola.exitedBall = null;
  saveState();
  renderHistory();
  updateUI();
  alert('Listo: historial borrado y sistema desde cero (corrida #1). Tus parámetros y tu banco se conservaron.');
}

function factoryReset() {
  if (!confirm('Esto borra TODOS los datos de prueba guardados en este navegador (ventas, corridas, pozos e historial) y deja el sistema en ceros. ¿Continuar?')) return;
  if (!confirm('Segunda confirmación: el arranque en ceros no se puede deshacer. ¿Borrar todo ahora?')) return;
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* sin almacenamiento */ }
  try { location.reload(); } catch (e) { /* recarga manual */ }
}

function nextCorrida() {
  if (autoDraw.mode !== 'off') stopAuto('Sorteo automático detenido: la corrida terminó.');
  state.lastWinner = null;
  const fin = computeCorridaFinance();
  state.session.ventasTotales += fin.totalIncome;
  state.session.cartonesTotales += fin.totalCards;
  state.session.utilidadCasa += fin.casa;

  // El Acumulado: al cerrar la venta de la corrida se le suma su % de esa
  // venta; si cayó en esta corrida, vuelve a ceros (regla de Luis, 2026-12-16).
  if (state.acumuladoWonThisCorrida) {
    state.config.acumuladoPool = 0;
    state.config.bolaTope = state.config.bolaReinicio;
    state.config.juegosSinCaer = 0;
  } else {
    state.config.acumuladoPool = fin.acumuladoVivo;
    state.config.juegosSinCaer += 1;
    if (state.config.juegosSinCaer >= state.config.juegosParaSubir) {
      state.config.bolaTope += 1;
      state.config.juegosSinCaer = 0;
    }
  }

  const tiposJugados = [...new Set([
    ...state.physicalLots.map(l => CARD_TYPES[l.type].label),
    ...(state.virtualCards.length ? ['Virtual'] : [])
  ])].join(' + ') || CARD_TYPES[state.selectedType].label;

  state.session.historial.push({
    num: state.corridaNumber,
    type: tiposJugados,
    cards: fin.totalCards,
    income: fin.totalIncome,
    bolsa: state.corridaPremiosPagados,
    bolaTope: state.config.bolaTope
  });

  renderHistory();

  // Entregas que quedaron sin liquidar al cerrar la corrida: se cierran como
  // devueltas (sus folios no entraron; la venta ya se cerro con su aviso).
  state.consignments.forEach(c => {
    if (c.status === 'EN_PODER') { c.soldCards = soldCardsOf(c); c.returned = c.cards - c.soldCards; c.status = 'LIQUIDADO'; }
  });
  state.liqConsignmentId = null;

  // El Cachito: si no cayo, su tope sube 1 bola cada 3 o 4 partidas (regla de Luis)
  if (!state.cachitoWonThisCorrida && (state.config.cachitoPremio || 0) > 0) {
    state.cachitoJuegos += 1;
    if (state.cachitoJuegos >= state.cachitoIntervalo) {
      state.cachitoTope += 1;
      state.cachitoJuegos = 0;
      state.cachitoIntervalo = sortearIntervaloCachito();
    }
  }
  state.cachitoWonThisCorrida = false;
  // Si el Acumulado sigue autorizado y no cayo, la bola secreta se sortea de nuevo
  if (state.acumuladoActivo) state.acumuladoBolaSecreta = sortearBolaSecretaAcumulado();

  state.acumuladoWonThisCorrida = false;
  state.corridaPremiosPagados = 0;
  state.paidClaims = [];
  state.corridaNumber += 1;
  document.getElementById('corridaNumber').value = state.corridaNumber;
  state.salesLocked = false;
  state.physicalLots = [];
  state.virtualCards = [];
  state.drawnBalls = [];
  document.getElementById('currentBall').textContent = '--';
  setBallFace(document.getElementById('podiumBall'), null);
  tombola.marked = null; tombola.exiting = null; tombola.exitAnim = null; tombola.onExited = null; tombola.exitedBall = null;
  setBallFace(document.getElementById('currentBall'), null);
  const travelReset = document.getElementById('travelBall');
  if (travelReset) travelReset.style.opacity = '0';
  const tombolaStatusReset = document.getElementById('tombolaStatus');
  if (tombolaStatusReset) tombolaStatusReset.textContent = 'La tómbola está lista. Cierra la venta y saca la primera bola.';
  document.getElementById('virtualCurrentBall').textContent = '--';
  document.getElementById('recentBallsList').innerHTML = '';
  document.getElementById('cabinaStatusText').textContent = 'Venta abierta · Puedes sacar bolas al cerrar venta.';
  updateUI();
}

function renderHistory() {
  const tbody = document.getElementById('historyTableBody');
  if (state.session.historial.length === 0) { tbody.innerHTML = '<tr><td colspan="6" class="empty">Aún no hay corridas finalizadas.</td></tr>'; return; }
  tbody.innerHTML = state.session.historial.map(h => `
    <tr>
      <td>#${h.num}</td>
      <td>${h.type}</td>
      <td>${h.cards}</td>
      <td>${formatMoney(h.income)}</td>
      <td>${formatMoney(h.bolsa)}</td>
      <td>Bola #${h.bolaTope}</td>
    </tr>
  `).join('');
}



/* ================= SORTEO AUTOMATICO =================
   Un clic para empezar: las bolas salen solas, cada una con su proceso
   completo en la tombola y una pausa configurable entre bola y bola.
   Se pausa solo si un carton virtual canta CARTON LLENO o al llegar a 75. */
const autoDraw = { mode: 'off', timer: null, countdownTimer: null, pendingPause: false, remainingSec: 0 };

function setAutoStatus(text) {
  const el = document.getElementById('autoStatus');
  if (el) el.textContent = text;
}

function autoUI() {
  const start = document.getElementById('btnAutoStart');
  const stop = document.getElementById('btnAutoStop');
  const resume = document.getElementById('btnAutoResume');
  const drawBtn = document.getElementById('btnDrawBall');
  if (start) start.disabled = autoDraw.mode !== 'off';
  if (stop) stop.disabled = autoDraw.mode !== 'running';
  if (resume) resume.disabled = autoDraw.mode !== 'paused';
  if (drawBtn && !tombola.animating) drawBtn.disabled = autoDraw.mode === 'running';
}

function clearAutoTimers() {
  if (autoDraw.timer) { clearTimeout(autoDraw.timer); autoDraw.timer = null; }
  if (autoDraw.countdownTimer) { clearInterval(autoDraw.countdownTimer); autoDraw.countdownTimer = null; }
}

function stopAuto(reason) {
  autoDraw.mode = 'off';
  autoDraw.pendingPause = false;
  clearAutoTimers();
  autoUI();
  if (reason) setAutoStatus(reason);
  sendPantallaEvent({ type: 'auto-stop' });
}

function enterPaused(reason) {
  autoDraw.mode = 'paused';
  autoDraw.pendingPause = false;
  clearAutoTimers();
  autoUI();
  setAutoStatus(reason || 'Sorteo automático en PAUSA. Pulsa Continuar para seguir donde quedó.');
  sendPantallaEvent({ type: 'auto-pause' });
}

function pauseAuto() {
  if (autoDraw.mode !== 'running') return;
  // La pausa entra al instante; si una bola viene en el canal, aterriza y cuenta, pero ya no sale otra.
  enterPaused(tombola.animating
    ? 'Sorteo automático en PAUSA (la bola en curso termina su recorrido y cuenta). Pulsa Continuar para seguir.'
    : undefined);
}

function resumeAuto() {
  if (autoDraw.mode !== 'paused') return;
  autoDraw.mode = 'running';
  autoUI();
  setAutoStatus('Sorteo automático en curso: girando la tómbola…');
  scheduleNextAutoBall();
}

function afterAutoBall() {
  if (autoDraw.mode !== 'running') return;
  const virtualLleno = state.virtualCards.some(c => checkWinningPattern(c.matrix, state.drawnBalls, 'LLENO'));
  if (virtualLleno) {
    stopAuto('Sorteo automático DETENIDO: un cartón virtual cantó CARTÓN LLENO. Valídalo en el Validador de Cartón Ganador.');
    if (panelShouldSpeak()) speakText('¡Bingo! Se cantó cartón lleno. El sorteo se pausa para validar el folio.');
    document.getElementById('tombolaStatus').textContent = 'Sorteo detenido: hay un posible BINGO por validar.';
    return;
  }
  scheduleNextAutoBall();
}

function armAutoCountdown(remaining) {
  clearAutoTimers();
  autoDraw.remainingSec = remaining;
  setAutoStatus(`Sorteo automático en curso: siguiente bola en ${remaining} s…`);
  sendPantallaEvent({ type: 'auto-wait', sec: remaining });
  autoDraw.countdownTimer = setInterval(() => {
    autoDraw.remainingSec -= 1;
    if (autoDraw.remainingSec > 0 && autoDraw.mode === 'running') setAutoStatus(`Sorteo automático en curso: siguiente bola en ${autoDraw.remainingSec} s…`);
  }, 1000);
  autoDraw.timer = setTimeout(() => {
    if (autoDraw.countdownTimer) { clearInterval(autoDraw.countdownTimer); autoDraw.countdownTimer = null; }
    if (autoDraw.mode !== 'running') return;
    setAutoStatus('Sorteo automático en curso: girando la tómbola…');
    drawNextBall(afterAutoBall);
  }, remaining * 1000);
}
function scheduleNextAutoBall() {
  if (autoDraw.mode !== 'running') return;
  if (state.drawnBalls.length >= 75) {
    stopAuto('Sorteo automático terminado: salieron las 75 bolas.');
    return;
  }
  armAutoCountdown(Math.max(1, Math.round((state.autoPauseSec || 5) * (state.speedFactor || 1))));
}

function startAuto() {
  if (autoDraw.mode !== 'off') return;
  const fin = computeCorridaFinance();
  if (state.drawnBalls.length >= 75) {
    setAutoStatus('Ya salieron las 75 bolas de esta corrida.');
    return;
  }
  autoDraw.mode = 'running';
  autoUI();
  setAutoStatus('Sorteo automático en curso: girando la tómbola…'
    + (fin.totalCards === 0 ? ' (Sin cartones registrados: el sorteo corre igual, pero sin aviso de cartón lleno virtual.)' : '')
    + (isPantallaConnected()
      ? (pantallaAudioReady
        ? ' Pantalla conectada: el recorrido y el canto se ven y se escuchan en la TV.'
        : ' Pantalla conectada, pero su sonido aún no se activa: el canto sale del PANEL. En la ventana de la TV pulsa «Activar sonido de esta pantalla».')
      : ''));
  sendPantallaEvent({ type: 'auto-start' });
  drawNextBall(afterAutoBall);
}

/* ================= VISTA DE PANTALLA (exhibicion) ================= */
function prizesStripHTML(fin) {
  const chip = (label, amount) => `<div class="prize-chip"><span>${label}</span><strong>${formatMoney(amount)}</strong></div>`;
  let chips = chip('LÍNEA', fin.premioLinea) + chip('BINGO · CARTÓN LLENO', fin.premioLleno);
  if (state.patternGame) chips += chip('SUPERIOR / ESQUINAS / FIGURA', fin.premioInterno);
  chips += chip(state.acumuladoActivo ? 'EL ACUMULADO · ¡ACTIVO!' : 'EL ACUMULADO', fin.acumuladoVivo);
  if (fin.cachitoPremio > 0 && state.cachitoActivo) chips += chip('EL CACHITO · ¡ACTIVO DESDE LA BOLA 40!', fin.cachitoPremio);
  return chips;
}

function renderPantalla() {
  if (!IS_PANTALLA) return;
  const fin = computeCorridaFinance();
  const ppz = document.getElementById('pPrizes');
  if (ppz) ppz.innerHTML = prizesStripHTML(fin);
  const ppart = document.getElementById('pPartida');
  if (ppart) { const pd = partidaActual(); ppart.innerHTML = `<span>PARTIDA</span><strong>${pd.name.toUpperCase()}</strong><em>Se juega por: ${pd.desc}</em>`; }
  document.getElementById('pCorridaNum').textContent = state.corridaNumber;
  document.getElementById('pCachitoAmount').textContent = formatMoney(fin.acumuladoVivo);
  document.getElementById('pCachitoLimit').textContent = state.acumuladoActivo ? `¡ACTIVO! Sale hasta Bola #${state.config.bolaTope}` : 'Acumulado no activo';
  document.getElementById('pBallCount').textContent = state.drawnBalls.length;
  const last = state.drawnBalls[state.drawnBalls.length - 1];
  setBallFace(document.getElementById('pPodiumBall'), last != null ? last : null);
  document.getElementById('pRecentBalls').innerHTML = state.drawnBalls.slice(-5).reverse()
    .map(b => `<span class="mini-ball ballchip-${getLetterForNumber(b)}">${getLetterForNumber(b)}-${b}</span>`).join('');
  const pBoard = document.getElementById('pBoard');
  if (pBoard) pBoard.innerHTML = boardRowsHTML('board-cell p-board-cell');
  const pw = document.getElementById('pWinner');
  if (pw) {
    const w = state.lastWinner;
    if (w) {
      pw.classList.remove('hidden');
      pw.innerHTML = `<div class="p-winner-banner">&#127942; ¡CARTÓN GANADOR! FOLIO ${w.label} &mdash; ${(w.prizeLabel || w.prize || '').toUpperCase()} &middot; ${formatMoney(w.total)}${w.wonAcumulado ? ' &middot; ¡INCLUYE EL ACUMULADO!' : ''}${w.wonCachito ? ' &middot; ¡INCLUYE EL CACHITO!' : ''}${w.shared ? ` &middot; PREMIO COMPARTIDO ENTRE ${w.shared + 1} CARTONES` : ''}</div><div class="p-winner-card">${buildTicketHTML(w.label, w.type, w.matrix)}</div>`;
    } else {
      pw.classList.add('hidden');
      pw.innerHTML = '';
    }
  }
  const pp = document.getElementById('pPattern');
  if (pp) {
    const pg = state.patternGame;
    if (pg && PATTERNS[pg.key]) {
      pp.classList.remove('hidden');
      pp.innerHTML = `<div class="podium-label">Juego interno &mdash; ${pg.name}</div>${patternGridHTML(pg.key, 'pattern-grid-lg')}<div class="p-pattern-note">Las casillas doradas van <strong>REGALADAS</strong> en todos los cartones</div>`;
    } else { pp.classList.add('hidden'); pp.innerHTML = ''; }
  }
  if (!tombola.animating) {
    document.getElementById('pTombolaStatus').textContent = state.drawnBalls.length
      ? `Última bola cantada: ${getLetterForNumber(last)}-${last}. Esperando la siguiente…`
      : 'Esperando el sorteo…';
  }
}

let lastPantallaEventT = 0;
let pLastBall = -1;
let pLastWinnerKey = null;
let pLastPatternKey = null;
let pLastPartidaKey = null;
let pLastAcumActivo = null;
let pLastCachActivo = null;
let pAudioUnlocked = false;
function pantallaAfterState() {
  const last = state.drawnBalls[state.drawnBalls.length - 1];
  if (last != null && last !== pLastBall) {
    pLastBall = last;
    pantallaPlayBall(last);
  } else {
    renderPantalla();
  }
  const w = state.lastWinner;
  const wk = w ? w.key : null;
  if (wk && wk !== pLastWinnerKey) {
    speakText(`¡Cartón ganador! Folio ${w.label}. Premio de ${w.prize === 'LLENO' ? 'cartón lleno' : 'línea'} por ${formatMoney(w.total)}.`);
  }
  pLastWinnerKey = wk;
  const pgk = state.patternGame ? state.patternGame.key + '|' + state.patternGame.ts : null;
  if (pgk && pgk !== pLastPatternKey) {
    speakText(`Juego interno. ${state.patternGame.name}. Las casillas de la figura van regaladas en todos los cartones.`);
  }
  pLastPatternKey = pgk;
  const aAct = !!state.acumuladoActivo;
  if (pLastAcumActivo !== null && aAct !== pLastAcumActivo && aAct) speakText('¡Atención! El Acumulado quedó autorizado y está en juego.');
  pLastAcumActivo = aAct;
  const cAct = !!state.cachitoActivo;
  if (pLastCachActivo !== null && cAct !== pLastCachActivo && cAct) speakText('¡Atención! El Cachito quedó autorizado y está en juego.');
  pLastCachActivo = cAct;
  const pdk = state.partida || 'LINEA';
  if (pdk !== pLastPartidaKey) {
    if (pLastPartidaKey !== null) speakText(`Partida: ${partidaActual().name}. Se juega por: ${partidaActual().desc}.`);
    pLastPartidaKey = pdk;
  }
}
function pantallaSyncFromState() {
  loadState();
  pantallaAfterState();
}
function pantallaApplySnapshot(snap) {
  if (!snap || !Array.isArray(snap.drawnBalls)) return;
  for (const k of Object.keys(snap)) state[k] = snap[k];
  pantallaAfterState();
}
function pullFromOpener() {
  try {
    if (window.opener && !window.opener.closed && typeof window.opener.__bolaDeOroSnapshot === 'function') {
      const snap = window.opener.__bolaDeOroSnapshot();
      if (snap) pantallaApplySnapshot(snap);
    }
  } catch (e) { /* la ventana madre no responde */ }
}
function pantallaPlayBall(n) {
  const label = `${getLetterForNumber(n)}-${n}`;
  const status = document.getElementById('pTombolaStatus');
  const travel = document.getElementById('pTravelBall');
  const track = document.getElementById('pChannelTrack');
  tombola.animating = true;
  tombola.marked = n;
  tombola.exiting = null;
  tombola.exitedBall = null;
  tombola.agitation = 3.2;
  renderPantalla();
  if (status) status.textContent = 'La tómbola está girando…';
  const speedF = state.speedFactor || 1;
  setTimeout(() => {
    if (status) status.textContent = `La bola ${label} va a la salida…`;
    tombola.agitation = 1.6;
    tombola.exiting = n;
    tombola.marked = null;
    tombola.onExited = startPantallaChannel;
    setTimeout(() => {
      if (tombola.onExited) {
        const cb = tombola.onExited; tombola.onExited = null;
        tombola.exiting = null; tombola.exitAnim = null; tombola.exitedBall = n;
        cb();
      }
    }, 2600);
  }, Math.round(700 * speedF));
  function startPantallaChannel() {
    if (status) status.textContent = `La bola ${label} salió de la tómbola y viene por el canal…`;
    if (tombola.use3D && window.Tombola3D && window.Tombola3D.playTravel(n, Math.round(1300 * speedF), finishPantallaPlay)) return;
    if (!track || !travel || typeof travel.animate !== 'function') { finishPantallaPlay(); return; }
    const travelDist = Math.max(60, track.clientWidth - 84);
    setBallFace(travel, n);
    travel.style.opacity = '1';
    const rollDeg = Math.round((travelDist / (2 * Math.PI * 31)) * 360);
    const roll = travel.animate([
      { transform: 'translate(0, 0) rotate(0deg) scale(0.55)', opacity: '0.35' },
      { transform: `translate(${travelDist * 0.18}px, -2px) rotate(${Math.round(rollDeg * 0.18)}deg) scale(1)`, opacity: '1', offset: 0.18 },
      { transform: `translate(${travelDist * 0.55}px, -5px) rotate(${Math.round(rollDeg * 0.55)}deg)`, offset: 0.55 },
      { transform: `translate(${travelDist * 0.82}px, 0px) rotate(${Math.round(rollDeg * 0.82)}deg)`, offset: 0.82 },
      { transform: `translate(${travelDist}px, 0px) rotate(${rollDeg}deg)` }
    ], { duration: Math.round(1300 * speedF), easing: 'cubic-bezier(.25,.7,.35,1)' });
    roll.onfinish = () => { travel.style.opacity = '0'; finishPantallaPlay(); };
  }
  function finishPantallaPlay() {
    tombola.animating = false;
    tombola.agitation = 1;
    renderPantalla();
    if (status) status.textContent = `Bola cantada: ${label}.`;
    speakBall(n);
  }
}
function handlePantallaEvent(data) {
  if (!data || !data.type || data.t === lastPantallaEventT) return;
  lastPantallaEventT = data.t;
  if (data.type === 'auto-wait') {
    const st = document.getElementById('pTombolaStatus');
    if (st && !tombola.animating) st.textContent = `Sorteo automático: siguiente bola en ${data.sec} s…`;
  } else if (data.type === 'draw-commit') {
    pantallaSyncFromState();
  }
}

// Eventos
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
  });
});

document.querySelectorAll('.color-option').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.color-option').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.selectedType = btn.dataset.type;
    updateRangePreview();
    updateUI();
  });
});

document.getElementById('folioStart').addEventListener('input', updateRangePreview);
document.getElementById('folioEnd').addEventListener('input', updateRangePreview);
document.getElementById('btnAddRange').addEventListener('click', registerPhysicalRange);
const btnAddSellerEl = document.getElementById('btnAddSeller');
if (btnAddSellerEl) btnAddSellerEl.addEventListener('click', addSeller);
const btnAddSoldEl = document.getElementById('btnAddSoldRange');
if (btnAddSoldEl) btnAddSoldEl.addEventListener('click', addSoldRange);
const btnCloseConsEl = document.getElementById('btnCloseConsignment');
if (btnCloseConsEl) btnCloseConsEl.addEventListener('click', closeConsignment);
const btnCancelLiqEl = document.getElementById('btnCancelLiq');
if (btnCancelLiqEl) btnCancelLiqEl.addEventListener('click', () => { state.liqConsignmentId = null; renderLiqPanel(); });
document.getElementById('btnLockSales').addEventListener('click', () => {
  const pendientes = state.consignments.filter(c => c.status === 'EN_PODER');
  if (pendientes.length && !confirm(`Hay ${pendientes.length} entrega(s) sin liquidar (${pendientes.map(c => c.sellerName).join(', ')}). Esos folios NO cuentan como vendidos y NO podrán cobrar premio. ¿Cerrar la venta de todos modos?`)) return;
  state.salesLocked = true;
  document.getElementById('taquillaMsg').textContent = 'Venta cerrada. Pasa a Cabina y Sorteo.';
  document.getElementById('cabinaStatusText').textContent = 'Venta cerrada · Listo para iniciar sorteo.';
  updateUI();
});

document.getElementById('btnDrawBall').addEventListener('click', drawNextBall);
document.getElementById('btnNextCorrida').addEventListener('click', nextCorrida);
document.getElementById('btnBuyVirtual').addEventListener('click', buyVirtualCard);
document.getElementById('autoDaubToggle').addEventListener('change', renderVirtualCards);
document.getElementById('btnValidateFolio').addEventListener('click', () => validateFolio('cabina'));
const tBtnValidate = document.getElementById('tBtnValidateFolio');
if (tBtnValidate) tBtnValidate.addEventListener('click', () => validateFolio('taquilla'));
const tBtnConfirm = document.getElementById('tBtnConfirmWinner');
if (tBtnConfirm) tBtnConfirm.addEventListener('click', confirmWinner);
document.getElementById('validateFolioInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') validateFolio('cabina'); });
const tFolioInput = document.getElementById('tValidateFolioInput');
if (tFolioInput) tFolioInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') validateFolio('taquilla'); });
document.getElementById('btnConfirmWinner').addEventListener('click', confirmWinner);
const pSelEl = document.getElementById('partidaSelect');
if (pSelEl) pSelEl.addEventListener('change', (e) => setPartida(e.target.value));
const btnAuthAcu = document.getElementById('btnAuthAcumulado');
if (btnAuthAcu) btnAuthAcu.addEventListener('click', toggleAcumulado);
const btnAuthCac = document.getElementById('btnAuthCachito');
if (btnAuthCac) btnAuthCac.addEventListener('click', toggleCachito);
const btnSaveCachAmt = document.getElementById('btnSaveCachitoAmount');
if (btnSaveCachAmt) btnSaveCachAmt.addEventListener('click', saveCachitoAmount);
const btnRS = document.getElementById('btnResetSession');
if (btnRS) btnRS.addEventListener('click', resetSession);
const btnFR = document.getElementById('btnFactoryReset');
if (btnFR) btnFR.addEventListener('click', factoryReset);

document.getElementById('btnSaveConfig').addEventListener('click', () => {
  const sumaDistribucion = (parseFloat(document.getElementById('cfgPctPremios').value) || 0)
    + (parseFloat(document.getElementById('cfgPctAcumulado').value) || 0)
    + (parseFloat(document.getElementById('cfgPctCasa').value) || 0);
  const sumaPremios = (parseFloat(document.getElementById('cfgPctLinea').value) || 0)
    + (parseFloat(document.getElementById('cfgPctLleno').value) || 0);
  if (sumaDistribucion !== 100) {
    document.getElementById('cfgMsg').textContent = `Error: % Premios + % Acumulado + % Casa deben sumar 100 (ahora suman ${sumaDistribucion}). No se guardó nada.`;
    return;
  }
  if (sumaPremios !== 100) {
    document.getElementById('cfgMsg').textContent = `Error: % Línea + % Cartón Lleno deben sumar 100 (ahora suman ${sumaPremios}). No se guardó nada.`;
    return;
  }
  state.config.pctPremios = parseFloat(document.getElementById('cfgPctPremios').value) || 65;
  state.config.pctAcumulado = parseFloat(document.getElementById('cfgPctAcumulado').value) || 0;
  state.config.pctCachito = state.config.pctAcumulado;
  state.config.pctCasa = parseFloat(document.getElementById('cfgPctCasa').value) || 25;
  state.config.pctLinea = parseFloat(document.getElementById('cfgPctLinea').value) || 20;
  state.config.pctLleno = parseFloat(document.getElementById('cfgPctLleno').value) || 80;
  const cfgPctInternoEl = document.getElementById('cfgPctInterno');
  if (cfgPctInternoEl) state.config.pctJuegoInterno = Math.min(100, Math.max(0, parseFloat(cfgPctInternoEl.value) || 0));
  const cachitoAnterior = state.config.cachitoPremio || 0;
  state.config.cachitoPremio = parseFloat(document.getElementById('cfgCachitoPremio').value) || 0;
  const cachitoCambio = state.config.cachitoPremio !== cachitoAnterior;
  if (cachitoCambio) resetCachitoCycle();
  state.config.bolaTope = parseInt(document.getElementById('cfgBolaTope').value, 10) || 35;
  state.config.bolaReinicio = state.config.bolaTope;
  state.config.juegosParaSubir = parseInt(document.getElementById('cfgJuegosSubir').value, 10) || 2;
  state.config.bankSize = parseInt(document.getElementById('cfgBankSize').value, 10) || 200;
  state.config.bankSalt = document.getElementById('cfgBankSalt').value.trim() || 'BOLA-DE-ORO-2026';
  const bankSizeViewSave = document.getElementById('bankSizeView');
  if (bankSizeViewSave) bankSizeViewSave.value = state.config.bankSize;
  document.getElementById('cfgMsg').textContent = cachitoCambio ? 'Parámetros actualizados. El Cachito estrenó ciclo nuevo con la nueva cantidad (ventana desde la bola 40, tope en la bola 45).' : 'Parámetros actualizados correctamente.';
  updateUI();
});

const btnAutoStartEl = document.getElementById('btnAutoStart');
if (btnAutoStartEl) btnAutoStartEl.addEventListener('click', startAuto);
const btnAutoStopEl = document.getElementById('btnAutoStop');
if (btnAutoStopEl) btnAutoStopEl.addEventListener('click', pauseAuto);
const btnAutoResumeEl = document.getElementById('btnAutoResume');
if (btnAutoResumeEl) btnAutoResumeEl.addEventListener('click', resumeAuto);
const voiceToggleEl2 = document.getElementById('voiceToggle');
if (voiceToggleEl2) {
  voiceToggleEl2.addEventListener('change', (e) => {
    state.voiceOn = e.target.checked;
    saveState();
    if (!state.voiceOn && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    setAutoStatus(state.voiceOn ? 'Voz activada: las bolas se cantarán en voz alta.' : 'Voz desactivada: las bolas las canta una persona en físico.');
  });
}
const voiceVolumeEl2 = document.getElementById('voiceVolume');
if (voiceVolumeEl2) {
  voiceVolumeEl2.addEventListener('input', (e) => {
    state.voiceVolume = (parseInt(e.target.value, 10) || 0) / 100;
    saveState();
  });
}

['voiceVolume', 'voiceRate'].forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('change', () => { if (state.voiceOn) speakText('Bola de Oro'); });
});

const voiceRateEl2 = document.getElementById('voiceRate');
if (voiceRateEl2) {
  voiceRateEl2.addEventListener('input', (e) => {
    state.voiceRate = (parseInt(e.target.value, 10) || 100) / 100;
    saveState();
  });
}

const speedFactorEl = document.getElementById('speedFactor');
if (speedFactorEl) {
  speedFactorEl.addEventListener('change', (e) => {
    const oldFactor = state.speedFactor || 1;
    state.speedFactor = parseFloat(e.target.value) || 1;
    saveState();
    if (autoDraw.mode === 'running' && autoDraw.timer) {
      // La espera en curso se re-escala al momento: el cambio se nota ya, no hasta la otra bola
      const scaled = Math.max(1, Math.round((autoDraw.remainingSec || 1) * (state.speedFactor / oldFactor)));
      armAutoCountdown(scaled);
      setAutoStatus(`Velocidad ajustada: ${e.target.selectedOptions[0].text}. La espera se ajustó a ${scaled} s.`);
    } else {
      setAutoStatus(`Velocidad ajustada: ${e.target.selectedOptions[0].text}. Aplica desde la siguiente bola.`);
    }
  });
}
const autoIntervalEl = document.getElementById('autoInterval');
if (autoIntervalEl) {
  autoIntervalEl.addEventListener('change', (e) => {
    state.autoPauseSec = parseInt(e.target.value, 10) || 5;
    saveState();
  });
}

document.addEventListener('click', (e) => {
  if (!e.target.closest) return;
  const nb = e.target.closest('[data-next-type]');
  if (nb) {
    const t = nb.dataset.nextType;
    const printed = bankPrintedFor(t);
    const from = printed + 1, to = Math.min(state.config.bankSize, printed + (state.config.bankPackSize || 400));
    if (from <= to) downloadCardImages(t, from, to, true);
    return;
  }
  const rb = e.target.closest('[data-redl-type]');
  if (rb) { downloadCardImages(rb.dataset.redlType, parseInt(rb.dataset.from, 10), parseInt(rb.dataset.to, 10), false); return; }
  const xb = e.target.closest('[data-reset-type]');
  if (xb) { resetBankProduction(xb.dataset.resetType); return; }
});
const bankPackSizeEl = document.getElementById('bankPackSize');
if (bankPackSizeEl) {
  bankPackSizeEl.value = String(state.config.bankPackSize || 400);
  bankPackSizeEl.addEventListener('change', () => {
    state.config.bankPackSize = parseInt(bankPackSizeEl.value, 10) || 400;
    saveState(); renderBankStatus();
  });
}
const btnLaunchPatternEl = document.getElementById('btnLaunchPattern');
if (btnLaunchPatternEl) btnLaunchPatternEl.addEventListener('click', () => launchPattern(document.getElementById('patternSelect').value));
const btnRandomPatternEl = document.getElementById('btnRandomPattern');
if (btnRandomPatternEl) btnRandomPatternEl.addEventListener('click', () => launchPattern('RANDOM'));
const btnClearPatternEl = document.getElementById('btnClearPattern');
if (btnClearPatternEl) btnClearPatternEl.addEventListener('click', clearPattern);
const btnBankGrowEl = document.getElementById('btnBankGrow');
if (btnBankGrowEl) {
  btnBankGrowEl.addEventListener('click', () => {
    state.config.bankSize = Math.min(2000, (state.config.bankSize || 200) + 100);
    const view = document.getElementById('bankSizeView');
    if (view) view.value = state.config.bankSize;
    const cfg = document.getElementById('cfgBankSize');
    if (cfg) cfg.value = state.config.bankSize;
    saveState();
    renderBankStatus();
    document.getElementById('bankMsg').textContent = `Folios creados: ahora el banco tiene ${state.config.bankSize} folios por color, listos para descargar.`;
  });
}
const bankSerieEl = document.getElementById('bankSerie');
if (bankSerieEl) {
  bankSerieEl.addEventListener('change', () => {
    state.config.bankSerie = bankSerieEl.value.trim().toUpperCase();
    saveState();
    renderBankStatus();
  });
}
const btnPreviewCardEl = document.getElementById('btnPreviewCard');
if (btnPreviewCardEl) {
  btnPreviewCardEl.addEventListener('click', () => {
    const type = document.getElementById('previewType').value;
    const folio = parseInt(document.getElementById('previewFolio').value, 10) || 1;
    const serie = (state.config.bankSerie || '').toUpperCase();
    document.getElementById('bankPreview').innerHTML = renderPrintableCard(type, serie, folio);
  });
}

const btnPantallaEl = document.getElementById('btnPantalla');
if (btnPantallaEl) {
  btnPantallaEl.addEventListener('click', () => {
    const url = location.pathname + '?pantalla=1';
    const win = window.open(url, 'bolaDeOroPantalla', 'width=1280,height=820');
    if (!win) {
      alert('Tu navegador bloqueó la ventana de pantalla. Permite las ventanas emergentes para este sitio y vuelve a intentarlo.');
    }
  });
}
const btnSoundOnEl = document.getElementById('btnSoundOn');
if (btnSoundOnEl && IS_PANTALLA) {
  const unlockAudio = () => {
    if (pAudioUnlocked) return;
    pAudioUnlocked = true;
    btnSoundOnEl.classList.add('hidden');
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (e) { /* sin voz */ }
      speakText('Sonido activado. Bola de Oro Bingo.');
    }
    try { localStorage.setItem('bolaDeOroHola', JSON.stringify({ t: Date.now(), audio: true })); } catch (e) { /* sin almacenamiento */ }
    if (pantallaChannel) { try { pantallaChannel.postMessage({ type: 'hola', t: Date.now(), audio: true }); } catch (e) { /* canal cerrado */ } }
  };
  btnSoundOnEl.addEventListener('click', unlockAudio);
  document.addEventListener('pointerdown', unlockAudio, { once: true });
}

const btnFullscreenEl = document.getElementById('btnFullscreen');
if (btnFullscreenEl) {
  btnFullscreenEl.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  });
}

document.getElementById('btnExportCSV').addEventListener('click', () => {
  const rows = [['Corrida', 'Carton', 'Cartones_Activos', 'Venta_MXN', 'Premios_Pagados_MXN', 'Bola_Tope']];
  state.session.historial.forEach(h => {
    rows.push([h.num, h.type, h.cards, h.income.toFixed(2), h.bolsa.toFixed(2), h.bolaTope]);
  });
  const csv = rows.map(r => r.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'corte_bola_de_oro_bingo.csv';
  a.click();
});

document.getElementById('corridaNumber').addEventListener('change', (e) => {
  const n = parseInt(e.target.value, 10);
  if (n >= 1) { state.corridaNumber = n; updateUI(); }
});

function applyOperationMode() {
  const mode = state.operationMode;
  const virtualTabBtn = document.querySelector('[data-tab="virtual"]');
  if (virtualTabBtn) virtualTabBtn.style.display = mode === 'physical' ? 'none' : '';
  const btnBuy = document.getElementById('btnBuyVirtual');
  if (btnBuy) btnBuy.disabled = mode === 'physical';
  const btnAdd = document.getElementById('btnAddRange');
  if (btnAdd) btnAdd.disabled = mode === 'virtual';
  if (mode === 'physical') {
    const panel = document.getElementById('tab-virtual');
    if (panel) panel.classList.remove('active');
  }
}
window.applyOperationMode = applyOperationMode;
document.getElementById('operationMode').addEventListener('change', (e) => {
  state.operationMode = e.target.value;
  applyOperationMode();
  updateUI();
});

// Marcado manual: clic en celda cuando el auto-marcado está apagado
document.addEventListener('click', (e) => {
  const cell = e.target.closest('.ticket-cell[data-num]');
  if (!cell) return;
  const autoDaub = document.getElementById('autoDaubToggle')?.checked ?? true;
  if (autoDaub) return;
  const folio = cell.dataset.folio;
  const num = parseInt(cell.dataset.num, 10);
  const card = state.virtualCards.find(c => c.folio === folio);
  if (card) {
    const idx = card.manualMarks.indexOf(num);
    if (idx >= 0) card.manualMarks.splice(idx, 1); else card.manualMarks.push(num);
    updateUI();
  } else {
    cell.classList.toggle('marked');
  }
});

loadState();
restoreControlsFromState();
tombolaInit();
if (IS_PANTALLA) {
  document.body.classList.add('pantalla-mode');
  renderPantalla();
  pLastBall = state.drawnBalls.length ? state.drawnBalls[state.drawnBalls.length - 1] : -1;
  pLastWinnerKey = state.lastWinner ? state.lastWinner.key : null;
  pullFromOpener();
  setInterval(pullFromOpener, 1000);
  const beat = () => {
    try { localStorage.setItem('bolaDeOroHola', JSON.stringify({ t: Date.now(), audio: pAudioUnlocked })); } catch (e) { /* sin almacenamiento */ }
    if (pantallaChannel) { try { pantallaChannel.postMessage({ type: 'hola', t: Date.now(), audio: pAudioUnlocked }); } catch (e) { /* canal cerrado */ } }
  };
  beat();
  setInterval(beat, 2500);
  if (pantallaChannel) pantallaChannel.onmessage = (e) => handlePantallaEvent(e.data);
  window.addEventListener('storage', (e) => {
    if (e.key === 'bolaDeOroEvento' && e.newValue) {
      try { handlePantallaEvent(JSON.parse(e.newValue)); } catch (err) { /* evento ilegible */ }
    } else if (e.key === STORAGE_KEY) {
      pantallaSyncFromState();
    }
  });
}
if (!IS_PANTALLA) {
  if (pantallaChannel) pantallaChannel.onmessage = (e) => {
    if (e.data && e.data.type === 'hola') {
      pantallaSeenAt = Date.now();
      if (typeof e.data.audio === 'boolean') pantallaAudioReady = e.data.audio;
    }
  };
  window.addEventListener('storage', (e) => {
    if (e.key === 'bolaDeOroHola' && e.newValue) {
      pantallaSeenAt = Date.now();
      try { const hola = JSON.parse(e.newValue); if (typeof hola.audio === 'boolean') pantallaAudioReady = hola.audio; } catch (err) { /* latido simple */ }
    }
  });
}
applyOperationMode();
updateRangePreview();
updateUI();
