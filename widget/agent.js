/* ============================================================================
 * VIDRIALIA — Widget de chat + cotizador PDF (IJV Agency · DEMO)
 * ----------------------------------------------------------------------------
 * Patrón canónico IJV (mmdent/agent.js) extendido con:
 *   - Detección del bloque técnico [[COTIZACION]]{json}[[/COTIZACION]] que emite
 *     el agente, y su conversión a una cotización en PDF branded (jsPDF).
 * Sin dependencias externas de CDN: jsPDF va vendorizado en widget/vendor/.
 * IIFE puro, vanilla JS.
 * ============================================================================ */
(function () {
  'use strict';

  var THIS_SRC = (document.currentScript && document.currentScript.src) || '';
  var VENDOR_BASE = THIS_SRC ? THIS_SRC.replace(/\/[^\/]*$/, '/') : '/widget/';

  /* ---------------- Config con DEFAULTS embebidos (regla #11) ---------------- */
  var DEFAULTS = {
    n8nBase:        'https://meta.ijvagency.com',
    webhook:        'https://meta.ijvagency.com/webhook/vidrialia-demo-agent',
    privacyUrl:     '/politica-privacidad',
    logoUrl:        '/logo.jpg',
    primary:        '#1A1A1A',   /* carbón — marca Vidrialia */
    secondary:      '#262626',
    accent:         '#C6A24E',   /* dorado */
    accentSoft:     '#F1E6C8',
    fontFamily:     "'Segoe UI', system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif, 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji'",
    timeoutMs:      45000,
    maxRetries:     1,
    typewriter:     true,
    typewriterCps:  92,
    agentName:      'Vera',
    clientName:     'Vidrialia',
    igvPct:         18,
    areaMinM2:      1.5,
    welcomeMessage: 'Hola, soy Vera, la asesora virtual de Vidrialia. Puedo ayudarte a elegir tu ventana o mampara ideal y prepararte una cotización al instante. ¿Qué ambiente te gustaría transformar?'
  };
  var CFG = window.vidrialiaAgentConfig = window.vidrialiaAgentConfig || {};
  for (var k in DEFAULTS) { if (CFG[k] === undefined || CFG[k] === null) CFG[k] = DEFAULTS[k]; }

  var QUICK_BUTTONS = [
    { label: 'Cotizar una mampara', mensaje: 'Quiero cotizar una mampara' },
    { label: 'Ver las 3 líneas', mensaje: '¿Qué líneas de ventanas y mamparas tienen?' },
    { label: '¿Cuál me conviene?', mensaje: 'No sé cuál línea me conviene, ¿me ayudas a elegir?' }
  ];

  /* ---------------- Utilidades ---------------- */
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function parseMd(text) {
    var s = escapeHtml(text);
    s = s.replace(/```([\s\S]*?)```/g, function (_, c) { return '<pre>' + c + '</pre>'; });
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
    s = s.replace(/(^|\n)- (.+)/g, '$1<li>$2</li>');
    s = s.replace(/(<li>[\s\S]*?<\/li>)(?!\s*<li>)/g, '<ul>$1</ul>');
    s = s.replace(/\{\{[^}]+\}\}/g, '').replace(/\{first_name\}/gi, '')
      .replace(/\[(nombre|name|first_name|usuario|user)\]/gi, '');
    s = s.replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>');
    return '<p>' + s + '</p>';
  }
  function uuid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }
  function money(n) {
    try { return 'S/ ' + Number(n).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    catch (e) { return 'S/ ' + (Math.round(Number(n) * 100) / 100).toFixed(2); }
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  /* ---------------- Sesión (TTL 30 min, regla #61) ---------------- */
  var SESSION_TTL_MS = 30 * 60 * 1000;
  var SS_PREFIX = 'vidrialia_';
  function getSessionId() {
    var s = sessionStorage.getItem(SS_PREFIX + 'session_id');
    var last = parseInt(sessionStorage.getItem(SS_PREFIX + 'session_last') || '0', 10);
    var now = Date.now();
    if (!s || (last && (now - last) > SESSION_TTL_MS)) {
      s = uuid();
      sessionStorage.setItem(SS_PREFIX + 'session_id', s);
      sessionStorage.removeItem(SS_PREFIX + 'messages');
    }
    sessionStorage.setItem(SS_PREFIX + 'session_last', String(now));
    return s;
  }
  function resetSession() {
    sessionStorage.removeItem(SS_PREFIX + 'session_id');
    sessionStorage.removeItem(SS_PREFIX + 'session_last');
    sessionStorage.removeItem(SS_PREFIX + 'messages');
    return getSessionId();
  }
  function loadMessages() {
    try { return JSON.parse(sessionStorage.getItem(SS_PREFIX + 'messages') || '[]'); }
    catch (e) { return []; }
  }
  function saveMessage(role, text, quote) {
    try {
      var m = loadMessages();
      m.push({ role: role, text: text, quote: quote || null });
      if (m.length > 60) m = m.slice(-60);
      sessionStorage.setItem(SS_PREFIX + 'messages', JSON.stringify(m));
    } catch (e) { /* quota */ }
  }

  /* ---------------- CSS ---------------- */
  var CSS = [
    ':root{--v-primary:' + CFG.primary + ';--v-secondary:' + CFG.secondary + ';--v-accent:' + CFG.accent + ';--v-accent-soft:' + CFG.accentSoft + ';}',
    '.v-launcher{position:fixed;bottom:22px;right:22px;height:60px;padding:0 20px;border-radius:30px;background:var(--v-primary);color:#fff;border:1px solid rgba(255,255,255,.14);cursor:pointer;box-shadow:0 12px 34px rgba(0,0,0,.34);display:flex;align-items:center;gap:10px;z-index:2147483000;transition:transform .2s ease}',
    '.v-launcher:hover{transform:scale(1.05)}',
    '.v-launcher img{height:34px;width:auto;display:block;object-fit:contain}',
    '.v-launcher .v-lbl{font:600 14px ' + CFG.fontFamily + ';letter-spacing:.01em;color:#fff}',
    '.v-root *,.v-root *::before,.v-root *::after{box-sizing:border-box}',
    '.v-root{position:fixed;bottom:100px;right:22px;width:388px;max-width:calc(100vw - 24px);height:620px;max-height:calc(100vh - 120px);background:#fff;border-radius:18px;box-shadow:0 24px 70px rgba(0,0,0,.32);display:flex;flex-direction:column;overflow:hidden;z-index:2147483000;font-family:' + CFG.fontFamily + ';color:var(--v-secondary);transform:translateY(20px);opacity:0;pointer-events:none;transition:transform .25s ease,opacity .2s ease}',
    '.v-root.v-open{transform:translateY(0);opacity:1;pointer-events:auto}',
    '.v-head{background:var(--v-primary);color:#fff;padding:14px 16px;display:flex;align-items:center;gap:12px;border-bottom:2px solid var(--v-accent)}',
    '.v-head img{height:40px;width:auto;flex-shrink:0;display:block}',
    '.v-head .v-title{font-weight:700;font-size:15px;line-height:1.2;letter-spacing:.02em}',
    '.v-head .v-sub{font-size:11.5px;opacity:.8;letter-spacing:.02em}',
    '.v-head .v-actions{margin-left:auto;display:flex;gap:6px}',
    '.v-head button{background:rgba(255,255,255,.12);border:0;color:#fff;width:30px;height:30px;border-radius:50%;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:15px}',
    '.v-head button:hover{background:rgba(255,255,255,.26)}',
    '.v-msgs{flex:1;overflow-y:auto;padding:16px;background:#F7F6F3;display:flex;flex-direction:column;gap:10px;scroll-behavior:smooth}',
    '.v-msg{max-width:85%;padding:10px 13px;border-radius:14px;font-size:14px;line-height:1.46;word-wrap:break-word}',
    '.v-msg p{margin:0 0 6px}.v-msg p:last-child{margin:0}',
    '.v-msg ul{margin:4px 0 4px 18px;padding:0}.v-msg li{margin:2px 0}',
    '.v-msg a{color:var(--v-primary);text-decoration:underline}',
    '.v-msg code{background:rgba(0,0,0,.07);padding:1px 5px;border-radius:4px;font-size:13px}',
    '.v-msg img{max-width:1.2em!important;max-height:1.2em!important;display:inline-block!important;vertical-align:text-bottom!important}',
    '.v-bot{align-self:flex-start;background:#fff;border:1px solid #EAE7E0;border-top-left-radius:4px;color:var(--v-secondary)}',
    '.v-user{align-self:flex-end;background:var(--v-primary);color:#fff;border-top-right-radius:4px}',
    '.v-user a{color:#fff}',
    '.v-typing{align-self:flex-start;display:flex;gap:4px;padding:11px 14px;background:#fff;border:1px solid #EAE7E0;border-radius:14px;border-top-left-radius:4px}',
    '.v-typing span{width:7px;height:7px;background:var(--v-accent);border-radius:50%;opacity:.4;animation:vBlink 1.2s infinite}',
    '.v-typing span:nth-child(2){animation-delay:.2s}.v-typing span:nth-child(3){animation-delay:.4s}',
    '@keyframes vBlink{0%,80%,100%{opacity:.3;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}',
    '.v-cta{display:flex;gap:8px;flex-wrap:wrap;margin:2px 0 4px}',
    '.v-pill{background:var(--v-accent-soft);color:var(--v-primary);border:1px solid rgba(198,162,78,.45);padding:6px 12px;border-radius:999px;font-size:12.5px;cursor:pointer;font-weight:600;transition:all .15s;font-family:inherit}',
    '.v-pill:hover{background:var(--v-primary);color:#fff;border-color:var(--v-primary)}',
    /* ---- Tarjeta de cotización ---- */
    '.v-quote{align-self:stretch;background:#fff;border:1px solid #EAE7E0;border-left:4px solid var(--v-accent);border-radius:12px;padding:14px 15px;margin:2px 0;box-shadow:0 3px 10px rgba(0,0,0,.05)}',
    '.v-quote .v-qh{display:flex;align-items:center;gap:8px;font-weight:700;color:var(--v-primary);font-size:13.5px;letter-spacing:.03em;text-transform:uppercase}',
    '.v-quote .v-qh svg{width:17px;height:17px;fill:var(--v-accent);flex-shrink:0}',
    '.v-qrow{display:flex;justify-content:space-between;font-size:12.5px;color:#555;padding:5px 0;border-bottom:1px dashed #ECE8DF}',
    '.v-qrow span:last-child{color:var(--v-secondary);font-weight:600;text-align:right}',
    '.v-qtot{display:flex;justify-content:space-between;align-items:baseline;margin-top:10px;padding-top:8px}',
    '.v-qtot .v-qt-l{font-size:12.5px;color:#666}',
    '.v-qtot .v-qt-v{font-size:20px;font-weight:800;color:var(--v-primary);letter-spacing:-.01em}',
    '.v-qnote{font-size:10.5px;color:#8a8578;margin-top:6px;line-height:1.4}',
    '.v-qbtn{margin-top:11px;width:100%;background:var(--v-primary);color:var(--v-accent);border:0;padding:11px;border-radius:9px;font-weight:700;cursor:pointer;font-size:13.5px;font-family:inherit;display:flex;align-items:center;justify-content:center;gap:8px;transition:filter .15s}',
    '.v-qbtn:hover{filter:brightness(1.18)}',
    '.v-qbtn svg{width:16px;height:16px;fill:var(--v-accent)}',
    '.v-qbtn:disabled{opacity:.6;cursor:wait}',
    '.v-input{display:flex;gap:8px;padding:12px;border-top:1px solid #EAE7E0;background:#fff;align-items:flex-end}',
    '.v-input textarea{flex:1;border:1px solid #DAD6CC;border-radius:12px;padding:10px 12px;font-family:inherit;font-size:14px;resize:none;max-height:100px;min-height:40px;color:var(--v-secondary)}',
    '.v-input textarea:focus{outline:none;border-color:var(--v-accent)}',
    '.v-input button{background:var(--v-primary);color:#fff;border:0;width:40px;height:40px;border-radius:50%;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0}',
    '.v-input button:disabled{opacity:.5;cursor:not-allowed}',
    '.v-input button svg{width:18px;height:18px;fill:#fff}',
    '.v-foot{padding:8px 12px 10px;background:#fff;border-top:1px solid #EAE7E0;text-align:center;font-size:10.5px;color:#8a8a8a;line-height:1.5}',
    '.v-foot a{color:var(--v-primary);text-decoration:none;font-weight:600}',
    '.v-foot a:hover{text-decoration:underline}',
    '.v-foot .v-powered{display:block;margin-top:3px;font-size:10px;color:#9a9a9a}',
    '.v-foot .v-powered a{color:#9a9a9a;font-weight:500}',
    '.v-toast{position:absolute;top:70px;left:50%;transform:translateX(-50%);background:var(--v-secondary);color:#fff;padding:8px 14px;border-radius:8px;font-size:12.5px;opacity:0;transition:opacity .2s;pointer-events:none;z-index:5}',
    '.v-toast.v-show{opacity:.96}',
    '@media (max-width:480px){.v-root{width:calc(100vw - 16px);height:calc(100vh - 90px);bottom:80px;right:8px}.v-launcher{bottom:16px;right:16px;height:54px;padding:0 16px}.v-launcher img{height:30px}.v-launcher .v-lbl{display:none}}'
  ].join('');

  var styleEl = document.createElement('style');
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  /* ---------------- UI ---------------- */
  var launcher = document.createElement('button');
  launcher.className = 'v-launcher';
  launcher.setAttribute('aria-label', 'Abrir chat Vidrialia');
  launcher.innerHTML = '<img src="' + escapeHtml(CFG.logoUrl) + '" alt="Vidrialia" /><span class="v-lbl">Cotiza aquí</span>';
  document.body.appendChild(launcher);

  var root = document.createElement('div');
  root.className = 'v-root';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Asistente virtual Vidrialia');
  root.innerHTML =
    '<div class="v-head">' +
      '<img src="' + escapeHtml(CFG.logoUrl) + '" alt="Vidrialia" />' +
      '<div>' +
        '<div class="v-title">Vidrialia</div>' +
        '<div class="v-sub">Cotizador · ' + escapeHtml(CFG.agentName) + '</div>' +
      '</div>' +
      '<div class="v-actions">' +
        '<button type="button" class="v-reset" aria-label="Reiniciar conversación" title="Nueva conversación">⟳</button>' +
        '<button type="button" class="v-close" aria-label="Cerrar chat" title="Cerrar">✕</button>' +
      '</div>' +
      '<div class="v-toast">Conversación reiniciada</div>' +
    '</div>' +
    '<div class="v-msgs" aria-live="polite" aria-atomic="false"></div>' +
    '<div class="v-input">' +
      '<textarea rows="1" maxlength="2000" placeholder="Escribe tu mensaje…" aria-label="Escribe tu mensaje"></textarea>' +
      '<button type="button" class="v-send" aria-label="Enviar">' +
        '<svg viewBox="0 0 24 24"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>' +
      '</button>' +
    '</div>' +
    '<div class="v-foot">' +
      'Al usar este chat aceptas la <a href="' + escapeHtml(CFG.privacyUrl) + '" target="_blank" rel="noopener">política de privacidad</a> de Vidrialia.' +
      '<span class="v-powered"><a href="https://ijvagency.com/" target="_blank" rel="noopener">Powered by IJV</a></span>' +
    '</div>';
  document.body.appendChild(root);

  /* Logo con fallback: nunca mostrar imagen rota (regla del launcher). */
  var MARK = '<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor" aria-hidden="true"><path d="M12 2L4 12l8 10 8-10L12 2zm0 4.2L16.6 12 12 17.8 7.4 12 12 6.2z"/></svg>';
  var lImg = launcher.querySelector('img');
  if (lImg) {
    var lFallback = function () { lImg.outerHTML = MARK; };
    lImg.onerror = lFallback;
    if (lImg.complete && lImg.naturalWidth === 0) lFallback();
  }
  var hImg = root.querySelector('.v-head img');
  if (hImg) {
    var hFallback = function () { hImg.style.display = 'none'; };
    hImg.onerror = hFallback;
    if (hImg.complete && hImg.naturalWidth === 0) hFallback();
  }

  var $msgs  = root.querySelector('.v-msgs');
  var $input = root.querySelector('textarea');
  var $send  = root.querySelector('.v-send');
  var $close = root.querySelector('.v-close');
  var $reset = root.querySelector('.v-reset');
  var $toast = root.querySelector('.v-toast');

  var isOpen = false, isBusy = false, welcomed = false;

  function scrollToBottom() {
    $msgs.scrollTop = $msgs.scrollHeight;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () { $msgs.scrollTop = $msgs.scrollHeight; });
    }
  }
  function showToast(t) {
    $toast.textContent = t; $toast.classList.add('v-show');
    setTimeout(function () { $toast.classList.remove('v-show'); }, 1800);
  }
  function pushUser(text, opts) {
    var div = document.createElement('div');
    div.className = 'v-msg v-user'; div.textContent = text;
    $msgs.appendChild(div); scrollToBottom();
    if (!opts || !opts.skipSave) saveMessage('user', text);
  }
  function pushBot(text, opts) {
    opts = opts || {};
    var div = document.createElement('div');
    div.className = 'v-msg v-bot';
    $msgs.appendChild(div);
    if (!opts.skipSave) saveMessage('bot', text);
    if (CFG.typewriter && !opts.instant) typewrite(div, text);
    else { div.innerHTML = parseMd(text); scrollToBottom(); }
    return div;
  }
  function typewrite(div, fullText) {
    var i = 0, step = Math.max(1, Math.round(CFG.typewriterCps / 30));
    var timer = setInterval(function () {
      i += step;
      if (i >= fullText.length) { clearInterval(timer); div.innerHTML = parseMd(fullText); scrollToBottom(); return; }
      div.innerHTML = parseMd(fullText.slice(0, i)); scrollToBottom();
    }, 33);
  }
  function pushCTA(buttons) {
    var row = document.createElement('div');
    row.className = 'v-cta';
    buttons.forEach(function (b) {
      var p = document.createElement('button');
      p.type = 'button'; p.className = 'v-pill'; p.textContent = b.label;
      p.addEventListener('click', b.onClick);
      row.appendChild(p);
    });
    $msgs.appendChild(row); scrollToBottom(); return row;
  }
  function showTyping() {
    var t = document.createElement('div');
    t.className = 'v-typing'; t.innerHTML = '<span></span><span></span><span></span>';
    $msgs.appendChild(t); scrollToBottom(); return t;
  }
  function removeEl(el) { if (el && el.parentNode) el.parentNode.removeChild(el); }

  /* ============================================================
   * COTIZACIÓN — parseo, cálculo, tarjeta y PDF
   * ============================================================ */
  var COTI_RE = /\[\[COTIZACION\]\]([\s\S]*?)\[\[\/COTIZACION\]\]/;

  function extractQuote(reply) {
    var m = reply.match(COTI_RE);
    if (!m) return { text: reply, quote: null };
    var text = reply.replace(m[0], '').replace(/\n{3,}/g, '\n\n').trim();
    var quote = null;
    try { quote = JSON.parse(m[1].trim()); } catch (e) { quote = null; }
    return { text: text, quote: quote };
  }

  /* Cálculo determinista: el LLM solo aporta specs + precio_m2 de la tabla. */
  function computeQuote(q) {
    var areaMin = CFG.areaMinM2;
    var items = (q.items || []).map(function (it) {
      var ancho = Number(it.ancho_m) || 0, alto = Number(it.alto_m) || 0;
      var cant = Math.max(1, Number(it.cantidad) || 1);
      var pm2 = Number(it.precio_m2) || 0;
      var areaUnit = ancho * alto;
      var areaFact = Math.max(areaUnit, areaMin);
      var subtotal = areaFact * pm2 * cant;
      return {
        ambiente: it.ambiente || '', linea: it.linea || '', sistema: it.sistema || '',
        ancho: ancho, alto: alto, cantidad: cant, vidrio: it.vidrio || '', color: it.color || '',
        precio_m2: pm2, areaUnit: areaUnit, areaFact: areaFact, subtotal: subtotal
      };
    });
    var subtotal = items.reduce(function (a, it) { return a + it.subtotal; }, 0);
    var igvPct = CFG.igvPct;
    var igv = subtotal * (igvPct / 100);
    var total = subtotal + igv;
    return {
      moneda: q.moneda || 'PEN', validez: Number(q.validez_dias) || 15,
      cliente: q.cliente || '', items: items,
      subtotal: subtotal, igvPct: igvPct, igv: igv, total: total
    };
  }

  function quoteNumber() {
    var d = new Date();
    var rnd = Math.floor(100 + Math.random() * 900);
    return 'COT-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + rnd;
  }
  function todayStr() {
    var d = new Date();
    return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
  }

  var DOC_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>';

  function renderQuoteCard(comp, meta) {
    var card = document.createElement('div');
    card.className = 'v-quote';
    var rows = comp.items.map(function (it) {
      var label = (it.ambiente ? it.ambiente + ' · ' : '') + 'Línea ' + it.linea +
                  ' (' + it.ancho.toFixed(2) + '×' + it.alto.toFixed(2) + 'm' + (it.cantidad > 1 ? ' ×' + it.cantidad : '') + ')';
      return '<div class="v-qrow"><span>' + escapeHtml(label) + '</span><span>' + money(it.subtotal) + '</span></div>';
    }).join('');
    card.innerHTML =
      '<div class="v-qh">' + DOC_ICON + ' Cotización ' + escapeHtml(meta.numero) + '</div>' +
      '<div style="margin-top:8px">' + rows + '</div>' +
      '<div class="v-qrow"><span>IGV (' + comp.igvPct + '%)</span><span>' + money(comp.igv) + '</span></div>' +
      '<div class="v-qtot"><span class="v-qt-l">Total referencial</span><span class="v-qt-v">' + money(comp.total) + '</span></div>' +
      '<div class="v-qnote">Precios referenciales instalados en Lima Metropolitana · Válido ' + comp.validez + ' días · Sujeto a visita técnica de medición.</div>' +
      '<button type="button" class="v-qbtn">' + DOC_ICON + ' Descargar cotización PDF</button>';
    $msgs.appendChild(card);
    scrollToBottom();
    var btn = card.querySelector('.v-qbtn');
    btn.addEventListener('click', function () {
      btn.disabled = true; var old = btn.innerHTML; btn.textContent = 'Generando PDF…';
      ensureJsPDF(function (err) {
        if (err) { btn.disabled = false; btn.innerHTML = old; showToast('No se pudo cargar el generador'); return; }
        try { buildPDF(comp, meta); } catch (e) { showToast('No se pudo generar el PDF'); }
        btn.disabled = false; btn.innerHTML = old;
      });
    });
    return card;
  }

  /* jsPDF vendorizado — carga perezosa desde la ruta del propio widget. */
  var _jspdfLoading = null;
  function ensureJsPDF(cb) {
    if (window.jspdf && window.jspdf.jsPDF) return cb(null);
    if (_jspdfLoading) { _jspdfLoading.push(cb); return; }
    _jspdfLoading = [cb];
    var s = document.createElement('script');
    s.src = VENDOR_BASE + 'vendor/jspdf.umd.min.js';
    s.onload = function () { var q = _jspdfLoading; _jspdfLoading = null; q.forEach(function (f) { f(window.jspdf ? null : new Error('jspdf')); }); };
    s.onerror = function () { var q = _jspdfLoading; _jspdfLoading = null; q.forEach(function (f) { f(new Error('load')); }); };
    document.head.appendChild(s);
  }

  /* Logo → dataURL para embeber en el PDF (preload en background). */
  var _logoData = null, _logoRatio = 1;
  (function preloadLogo() {
    try {
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () {
        try {
          var c = document.createElement('canvas');
          c.width = img.naturalWidth; c.height = img.naturalHeight;
          c.getContext('2d').drawImage(img, 0, 0);
          _logoData = c.toDataURL('image/jpeg', 0.92);
          _logoRatio = img.naturalWidth / img.naturalHeight;
        } catch (e) { _logoData = null; }
      };
      img.src = CFG.logoUrl;
    } catch (e) { /* noop */ }
  })();

  function buildPDF(comp, meta) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: 'mm', format: 'a4' });
    var W = 210, M = 15;
    var CHAR = [26, 26, 26], GOLD = [198, 162, 78], INK = [38, 38, 38], GREY = [110, 110, 110];

    /* Header carbón */
    doc.setFillColor(CHAR[0], CHAR[1], CHAR[2]);
    doc.rect(0, 0, W, 34, 'F');
    doc.setFillColor(GOLD[0], GOLD[1], GOLD[2]);
    doc.rect(0, 34, W, 1.2, 'F');
    if (_logoData) {
      var lh = 20, lw = Math.min(46, lh * _logoRatio);
      try { doc.addImage(_logoData, 'JPEG', M, 7, lw, lh); } catch (e) {}
    } else {
      doc.setTextColor(255, 255, 255); doc.setFont('times', 'normal'); doc.setFontSize(24);
      doc.text('VIDRIALIA', M, 20);
    }
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(17);
    doc.text('COTIZACIÓN', W - M, 15, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.setTextColor(GOLD[0], GOLD[1], GOLD[2]);
    doc.text(meta.numero, W - M, 22, { align: 'right' });
    doc.setTextColor(210, 210, 210);
    doc.text('Fecha: ' + meta.fecha, W - M, 27.5, { align: 'right' });

    var y = 46;
    /* Datos cliente / validez */
    doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
    doc.text('Cliente:', M, y);
    doc.setFont('helvetica', 'normal');
    doc.text(comp.cliente ? comp.cliente : 'Estimado cliente', M + 16, y);
    doc.setFont('helvetica', 'bold'); doc.text('Validez:', W - M - 42, y);
    doc.setFont('helvetica', 'normal'); doc.text(comp.validez + ' días', W - M - 27, y);
    y += 4;
    doc.setDrawColor(225, 221, 210); doc.setLineWidth(0.3); doc.line(M, y, W - M, y);
    y += 8;

    /* Tabla — encabezado */
    var cols = [
      { x: M,       w: 60, label: 'Descripción', align: 'left' },
      { x: M + 60,  w: 26, label: 'Medidas',     align: 'center' },
      { x: M + 86,  w: 14, label: 'Cant.',       align: 'center' },
      { x: M + 100, w: 34, label: 'P. unit. m²', align: 'right' },
      { x: M + 134, w: 46, label: 'Subtotal',    align: 'right' }
    ];
    doc.setFillColor(CHAR[0], CHAR[1], CHAR[2]);
    doc.rect(M, y - 5, W - 2 * M, 8, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5);
    cols.forEach(function (c) {
      var tx = c.align === 'right' ? c.x + c.w - 2 : (c.align === 'center' ? c.x + c.w / 2 : c.x + 2);
      doc.text(c.label, tx, y, { align: c.align });
    });
    y += 6;

    /* Filas */
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    comp.items.forEach(function (it, idx) {
      var desc = (it.sistema || ('Línea ' + it.linea)) + '';
      var sub1 = 'Línea ' + it.linea + (it.vidrio ? ' · Vidrio ' + it.vidrio : '') + (it.color ? ' · ' + it.color : '') + (it.ambiente ? ' · ' + it.ambiente : '');
      var descLines = doc.splitTextToSize(desc, cols[0].w - 3);
      var subLines = doc.splitTextToSize(sub1, cols[0].w - 3);
      var rowH = Math.max(11, 5 + descLines.length * 3.6 + subLines.length * 3.2);
      if (idx % 2 === 1) { doc.setFillColor(247, 245, 240); doc.rect(M, y - 4, W - 2 * M, rowH, 'F'); }
      var ty = y;
      doc.setTextColor(INK[0], INK[1], INK[2]); doc.setFont('helvetica', 'bold');
      doc.text(descLines, cols[0].x + 2, ty);
      doc.setFont('helvetica', 'normal'); doc.setTextColor(GREY[0], GREY[1], GREY[2]); doc.setFontSize(7.5);
      doc.text(subLines, cols[0].x + 2, ty + descLines.length * 3.6);
      doc.setFontSize(8.5); doc.setTextColor(INK[0], INK[1], INK[2]);
      var midY = ty + 1;
      doc.text(it.ancho.toFixed(2) + '×' + it.alto.toFixed(2) + 'm', cols[1].x + cols[1].w / 2, midY, { align: 'center' });
      doc.text('' + it.cantidad, cols[2].x + cols[2].w / 2, midY, { align: 'center' });
      doc.text(money(it.precio_m2).replace('S/ ', ''), cols[3].x + cols[3].w - 2, midY, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(money(it.subtotal).replace('S/ ', ''), cols[4].x + cols[4].w - 2, midY, { align: 'right' });
      y += rowH;
      doc.setDrawColor(233, 229, 218); doc.setLineWidth(0.2); doc.line(M, y - 3, W - M, y - 3);
    });

    /* Totales */
    y += 4;
    var tx0 = W - M - 70, tx1 = W - M;
    function totLine(label, val, bold, gold) {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(bold ? 11 : 9);
      doc.setTextColor(gold ? GOLD[0] : GREY[0], gold ? GOLD[1] : GREY[1], gold ? GOLD[2] : GREY[2]);
      if (bold) doc.setTextColor(CHAR[0], CHAR[1], CHAR[2]);
      doc.text(label, tx0, y);
      doc.text(val, tx1, y, { align: 'right' });
      y += bold ? 8 : 5.5;
    }
    totLine('Subtotal', money(comp.subtotal), false);
    totLine('IGV (' + comp.igvPct + '%)', money(comp.igv), false);
    doc.setDrawColor(GOLD[0], GOLD[1], GOLD[2]); doc.setLineWidth(0.5); doc.line(tx0, y - 3, tx1, y - 3);
    y += 2;
    totLine('TOTAL', money(comp.total), true);

    /* Incluye / notas */
    y += 4;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.text('La cotización incluye:', M, y); y += 5;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(GREY[0], GREY[1], GREY[2]);
    ['Fabricación e instalación en Lima Metropolitana.',
     'Medición técnica de confirmación en sitio.',
     'Garantía de fábrica sobre perfiles y sistema de rodamiento.'].forEach(function (t) {
      doc.text('•  ' + t, M + 1, y); y += 4.6;
    });
    y += 2;
    doc.setFontSize(7.6); doc.setTextColor(150, 145, 132);
    var disc = doc.splitTextToSize('Precios referenciales generados por el asistente virtual de Vidrialia para fines de demostración. El monto final se confirma tras la visita técnica de medición. No incluye trabajos de albañilería ni retiro de elementos existentes salvo indicación expresa.', W - 2 * M);
    doc.text(disc, M, y); y += disc.length * 3.4;

    /* Footer */
    var fy = 285;
    doc.setDrawColor(GOLD[0], GOLD[1], GOLD[2]); doc.setLineWidth(0.4); doc.line(M, fy - 4, W - M, fy - 4);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(CHAR[0], CHAR[1], CHAR[2]);
    doc.text('VIDRIALIA · Ventanas y Mamparas', M, fy);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8); doc.setTextColor(GREY[0], GREY[1], GREY[2]);
    doc.text('Showroom: César Canevaro 1238, Lince  ·  Calle 2 de Mayo 516, Miraflores — Lima', M, fy + 4.5);
    doc.text('ventas@vidrialia.com  ·  www.vidrialia.com', M, fy + 8.8);

    doc.save(meta.numero + '-Vidrialia.pdf');
  }

  /* ---------------- Call al agente ---------------- */
  function callAgent(message, attempt) {
    attempt = attempt || 0;
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, CFG.timeoutMs);
    return fetch(CFG.webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message, sessionId: getSessionId(), origin: window.location.origin, channel: 'web' }),
      signal: ctrl.signal
    })
    .then(function (r) { clearTimeout(timer); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .catch(function (err) { clearTimeout(timer); if (attempt < CFG.maxRetries) return callAgent(message, attempt + 1); throw err; });
  }

  /* ---------------- Envío ---------------- */
  function handleReply(rawReply) {
    var ex = extractQuote(rawReply);
    if (ex.text) pushBot(ex.text);
    if (ex.quote && ex.quote.items && ex.quote.items.length) {
      var comp = computeQuote(ex.quote);
      var meta = { numero: quoteNumber(), fecha: todayStr() };
      var card = renderQuoteCard(comp, meta);
      // Persistir para restaurar tras refresh
      saveMessage('quote', '', { comp: comp, meta: meta });
    }
  }
  function send(text) {
    text = (text || '').trim();
    if (!text || isBusy) return;
    pushUser(text);
    $input.value = ''; autoSize();
    isBusy = true; $send.disabled = true;
    var typing = showTyping();
    callAgent(text)
      .then(function (data) {
        removeEl(typing);
        var reply = (data && (data.output || data.response || data.text)) || 'Disculpa, no pude procesar tu mensaje. ¿Puedes reformularlo?';
        handleReply(reply);
      })
      .catch(function () {
        removeEl(typing);
        pushBot('Ups, tuve un problema de conexión. ¿Puedes intentarlo de nuevo?', { instant: true });
      })
      .then(function () { isBusy = false; $send.disabled = false; $input.focus(); });
  }

  function autoSize() {
    $input.style.height = 'auto';
    $input.style.height = Math.min($input.scrollHeight, 100) + 'px';
  }
  $input.addEventListener('input', autoSize);
  $input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send($input.value); }
  });
  $send.addEventListener('click', function () { send($input.value); });

  /* ---------------- Welcome / restore ---------------- */
  function showWelcome() {
    pushBot(CFG.welcomeMessage, { instant: true, skipSave: true });
    if (QUICK_BUTTONS.length) {
      pushCTA(QUICK_BUTTONS.map(function (b) {
        return { label: b.label, onClick: function () { send(b.mensaje); } };
      }));
    }
  }
  function restoreHistory() {
    var hist = loadMessages();
    if (!hist.length) return false;
    hist.forEach(function (m) {
      if (m.role === 'user') pushUser(m.text, { skipSave: true });
      else if (m.role === 'quote' && m.quote) renderQuoteCard(m.quote.comp, m.quote.meta);
      else pushBot(m.text, { instant: true, skipSave: true });
    });
    return true;
  }

  function openChat() {
    isOpen = true; root.classList.add('v-open'); launcher.style.display = 'none';
    if (!welcomed) { welcomed = true; getSessionId(); if (!restoreHistory()) showWelcome(); }
    setTimeout(function () { $input.focus(); }, 200);
  }
  function closeChat() { isOpen = false; root.classList.remove('v-open'); launcher.style.display = 'flex'; }
  launcher.addEventListener('click', openChat);
  $close.addEventListener('click', closeChat);
  $reset.addEventListener('click', function () {
    resetSession(); $msgs.innerHTML = ''; showToast('Conversación reiniciada');
    setTimeout(showWelcome, 250);
  });

  window.vidrialiaAgent = { open: openChat, close: closeChat, reset: function () { $reset.click(); }, send: send };
})();
