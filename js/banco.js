/* Bola de Oro Bingo - Banco de Cartones (generador, PNG, impresion, ZIP).
   Se carga ANTES de app.js: solo declara funciones y constantes globales. */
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
    if (advance) markBankProduction(type, from, to, serie, 'ZIP');
    msg.textContent = `Listo: ZIP con ${files.length} cartones en PNG fijo (${CARD_TYPES[type].label}, folios ${String(from).padStart(4, '0')} al ${String(to).padStart(4, '0')}). Cada carton es una imagen: el diseno ya no se mueve al imprimir ni al mandar a imprenta.`;
  } catch (err) {
    msg.textContent = 'No se pudieron generar las imagenes en este navegador. Prueba en Chrome actualizado.';
  }
  generatingImages = false;
}

function markBankProduction(type, from, to, serie, formato) {
  if ((state.bankSerieTracked || '') !== serie) { state.bankPrinted = { ROJO: 0, VERDE: 0, NEGRO15: 0, NEGRO20: 0 }; state.bankPackages = []; state.bankSerieTracked = serie; }
  if (!state.bankPrinted) state.bankPrinted = { ROJO: 0, VERDE: 0, NEGRO15: 0, NEGRO20: 0 };
  state.bankPrinted[type] = Math.max(state.bankPrinted[type] || 0, to);
  if (!Array.isArray(state.bankPackages)) state.bankPackages = [];
  state.bankPackages.push({ type, from, to, ts: Date.now(), serie, formato });
  saveState(); renderBankStatus();
}

/* ============ TABLOIDE PARA IMPRENTA (11x17 pulgadas) ============
   El paquete acomodado en hojas tabloide: 6 cartones por hoja en orden de
   folio (izquierda a derecha, arriba hacia abajo), con guias de corte.
   Listo para llevar a la imprenta y recortar. */
function tabloidLayout() {
  const pageW = 11, pageH = 17, margin = 0.35, cols = 2, rows = 3;
  const cellW = (pageW - margin * 2) / cols;
  const cellH = (pageH - margin * 2) / rows;
  const cardH = cellH - 0.24;
  const cardW = cardH * (1000 / 1240);
  return {
    pageW, pageH, margin, cols, rows, perPage: cols * rows, cardW, cardH,
    pos(i) {
      const slot = i % (cols * rows);
      const col = slot % cols, row = Math.floor(slot / cols);
      return {
        x: margin + col * cellW + (cellW - cardW) / 2,
        y: margin + row * cellH + (cellH - cardH) / 2,
        page: Math.floor(i / (cols * rows))
      };
    }
  };
}
let jspdfPromise = null;
function loadJsPDF() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  if (jspdfPromise) return jspdfPromise;
  const urls = [
    'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
    'https://unpkg.com/jspdf@2.5.1/dist/jspdf.umd.min.js'
  ];
  jspdfPromise = new Promise((resolve, reject) => {
    const tryUrl = (i) => {
      if (i >= urls.length) { reject(new Error('sin jspdf')); return; }
      const sc = document.createElement('script');
      sc.src = urls[i];
      sc.onload = () => { (window.jspdf && window.jspdf.jsPDF) ? resolve(window.jspdf.jsPDF) : tryUrl(i + 1); };
      sc.onerror = () => tryUrl(i + 1);
      document.head.appendChild(sc);
    };
    tryUrl(0);
  });
  return jspdfPromise;
}
let generatingTabloid = false;
async function downloadTabloidPDF(type, from, to, advance) {
  if (generatingTabloid || generatingImages) return;
  generatingTabloid = true;
  const msg = document.getElementById('bankMsg');
  const serie = (state.config.bankSerie || '').toUpperCase();
  const slug = type.toLowerCase();
  try {
    msg.textContent = 'Cargando el generador de PDF...';
    const JsPDF = await loadJsPDF();
    const L = tabloidLayout();
    const doc = new JsPDF({ unit: 'in', format: [L.pageW, L.pageH], orientation: 'portrait', compress: true });
    const total = to - from + 1;
    for (let f = from; f <= to; f++) {
      const i = f - from;
      const p = L.pos(i);
      if (i > 0 && p.page > L.pos(i - 1).page) doc.addPage([L.pageW, L.pageH], 'portrait');
      const cv = drawCardPNG(type, serie, f);
      const small = document.createElement('canvas');
      small.width = 660; small.height = Math.round(660 * 1240 / 1000);
      small.getContext('2d').drawImage(cv, 0, 0, small.width, small.height);
      const img = small.toDataURL('image/jpeg', 0.88);
      doc.addImage(img, 'JPEG', p.x, p.y, L.cardW, L.cardH);
      doc.setDrawColor(170, 170, 170);
      doc.setLineWidth(0.008);
      if (doc.setLineDashPattern) doc.setLineDashPattern([0.05, 0.04], 0);
      doc.rect(p.x, p.y, L.cardW, L.cardH);
      if (doc.setLineDashPattern) doc.setLineDashPattern([], 0);
      if (f % 12 === 0 || f === to) {
        msg.textContent = `Acomodando cartones en hojas tabloide... ${i + 1} de ${total}`;
        await new Promise(r => setTimeout(r, 0));
      }
    }
    doc.save(`cartones-tabloide-${slug}-${String(from).padStart(4, '0')}-${String(to).padStart(4, '0')}.pdf`);
    if (advance) markBankProduction(type, from, to, serie, 'TABLOIDE');
    const hojas = Math.ceil(total / L.perPage);
    msg.textContent = `Listo: PDF tamano TABLOIDE (11x17) con ${total} cartones acomodados en ${hojas} hojas, en orden de folio y con guias de corte (${CARD_TYPES[type].label}, folios ${String(from).padStart(4, '0')} al ${String(to).padStart(4, '0')}). Llevalo a la imprenta, imprimelo en tabloide y recorta por las guias.`;
  } catch (err) {
    msg.textContent = 'No se pudo generar el PDF tabloide en este navegador. Revisa tu conexion (el generador se descarga de internet) y prueba en Chrome actualizado.';
  }
  generatingTabloid = false;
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
      action = `<button type="button" class="btn btn-gold" data-next-type="${t}">Crear paquete siguiente: ${folioTxt(from)}&ndash;${folioTxt(to)}</button> <button type="button" class="btn btn-outline" data-next-tab-type="${t}">Tabloide PDF: ${folioTxt(from)}&ndash;${folioTxt(to)}</button>`;
    }
    const prog = printed > 0 ? `Creados hasta el ${folioTxt(printed)} de ${folioTxt(size)}` : `Sin paquetes creados: ${folioTxt(size)} folios listos`;
    return `<div class="bank-row"><span class="bank-dot dot-${t}"></span><div class="bank-row-info"><strong>${CARD_TYPES[t].label}</strong><span>${prog}</span></div><div class="bank-row-btns">${action}<button type="button" class="btn btn-outline" data-reset-type="${t}">Reiniciar</button></div></div>`;
  }).join('');
  const pkgs = (Array.isArray(state.bankPackages) ? state.bankPackages : []).filter(p => (p.serie || '') === serie).slice().reverse();
  if (pkgs.length) {
    html += `<h3 style="margin:1rem 0 0.5rem">Producci&oacute;n guardada</h3>` + pkgs.map(p => {
      const d = new Date(p.ts);
      const fecha = d.toLocaleDateString('es-MX', { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
      return `<div class="bank-row"><div class="bank-row-info"><strong>${CARD_TYPES[p.type].label}</strong><span>Paquete ${folioTxt(p.from)}&ndash;${folioTxt(p.to)} &middot; ${p.formato === 'TABLOIDE' ? 'PDF tabloide' : 'ZIP'} &middot; ${fecha}</span></div><div class="bank-row-btns"><button type="button" class="btn btn-outline" data-redl-type="${p.type}" data-from="${p.from}" data-to="${p.to}" data-fmt="${p.formato === 'TABLOIDE' ? 'TABLOIDE' : 'ZIP'}">Re-descargar ${p.formato === 'TABLOIDE' ? 'PDF' : 'ZIP'}</button></div></div>`;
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
