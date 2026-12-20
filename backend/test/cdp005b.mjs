// SPEC-005B · Arnés de navegador: Chrome instalado, perfil temporal, tubería local (sin puerto de depuración expuesto),
// frontend compilado servido por vite preview con proxy a la API real. Captura la red (solo método, ruta, nombres de
// campos y estado: nunca tokens ni valores) e intercepta respuestas con el dominio Fetch para simular cortes y errores.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { preview } from '../../frontend/node_modules/vite/dist/node/index.js';

export async function iniciarNavegador() {
  const web = await preview({ configFile: false, root: '../frontend', logLevel: 'silent', preview: { host: '127.0.0.1', port: 0, proxy: { '/api': 'http://127.0.0.1:' + process.env.PORT } } });
  const origen = 'http://127.0.0.1:' + web.httpServer.address().port;
  const temporal = mkdtempSync(join(process.env.HOME, 'chrome-'));
  const chrome = spawn('/usr/bin/google-chrome', ['--headless', '--disable-background-networking', '--disable-sync', '--no-first-run',
    '--no-default-browser-check', '--disable-dev-shm-usage', '--remote-debugging-pipe', '--user-data-dir=' + temporal],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const respuestas = new Map();
  const oyentes = new Set();
  let contador = 0, pendiente = '';
  chrome.stdio[4].setEncoding('utf8').on('data', (fragmento) => {
    const partes = (pendiente + fragmento).split('\0');
    pendiente = partes.pop();
    for (const parte of partes) {
      const r = JSON.parse(parte);
      if (r.id) { respuestas.get(r.id)?.(r); respuestas.delete(r.id); } else for (const o of oyentes) o(r);
    }
  });
  function enviar(method, params = {}, sessionId) {
    const id = ++contador;
    return new Promise((resolve, reject) => {
      const limite = setTimeout(() => reject(new Error('Tiempo agotado en ' + method)), 30000);
      respuestas.set(id, (r) => { clearTimeout(limite); r.error ? reject(new Error(method + ': ' + r.error.message)) : resolve(r.result); });
      chrome.stdio[3].write(JSON.stringify({ method, params, id, sessionId }) + '\0');
    });
  }
  const { targetId } = await enviar('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await enviar('Target.attachToTarget', { targetId, flatten: true });
  const s = (method, params) => enviar(method, params, sessionId);
  await s('Network.enable', {});
  await s('Page.enable', {});

  // ── Red: registro redactado de las llamadas a la API ──
  const red = [];
  const porId = new Map();
  oyentes.add((ev) => {
    if (ev.sessionId !== sessionId) return;
    if (ev.method === 'Network.requestWillBeSent' && ev.params.request.url.includes('/api/')) {
      const u = new URL(ev.params.request.url);
      let campos = null, cuerpo = null;
      if (ev.params.request.postData && /json/.test(ev.params.request.headers['Content-Type'] ?? ev.params.request.headers['content-type'] ?? '')) {
        try { cuerpo = JSON.parse(ev.params.request.postData); campos = Object.keys(cuerpo).sort(); } catch { campos = ['(no JSON)']; }
      }
      const x = { id: ev.params.requestId, metodo: ev.params.request.method, ruta: u.pathname, campos, cuerpo, status: null, fallo: null, t: Date.now() };
      porId.set(x.id, x); red.push(x);
    }
    if (ev.method === 'Network.responseReceived') { const x = porId.get(ev.params.requestId); if (x) x.status = ev.params.response.status; }
    if (ev.method === 'Network.loadingFailed') { const x = porId.get(ev.params.requestId); if (x) x.fallo = ev.params.errorText; }
    // Diagnóstico: solo el mensaje de las respuestas de error (nunca cuerpos exitosos).
    if (ev.method === 'Network.loadingFinished') {
      const x = porId.get(ev.params.requestId);
      if (x && x.status >= 400) s('Network.getResponseBody', { requestId: x.id }).then((r) => { try { x.mensaje = JSON.stringify(JSON.parse(r.body).message).slice(0, 160); } catch { /* sin JSON */ } }).catch(() => {});
    }
  });

  // ── Intercepción (Fetch): reglas por patrón; cada regla decide qué hacer con la petición pausada ──
  let reglas = [];
  async function interceptar(nuevas) {
    reglas = nuevas;
    if (!reglas.length) { await s('Fetch.disable', {}); return; }
    await s('Fetch.enable', { patterns: reglas.map((r) => ({ urlPattern: r.patron, requestStage: r.etapa ?? 'Response' })) });
  }
  oyentes.add(async (ev) => {
    if (ev.sessionId !== sessionId || ev.method !== 'Fetch.requestPaused') return;
    const p = ev.params, url = p.request.url;
    const etapa = p.responseStatusCode !== undefined || p.responseErrorReason ? 'Response' : 'Request';
    const regla = reglas.find((r) => (r.etapa ?? 'Response') === etapa && new RegExp(r.patron.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')).test(url));
    try {
      const accion = regla ? await regla.accion(p) : { tipo: 'seguir' };
      if (accion.tipo === 'fallar') await s('Fetch.failRequest', { requestId: p.requestId, errorReason: accion.razon ?? 'ConnectionReset' });
      else if (accion.tipo === 'responder') await s('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: accion.status,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, ...(accion.headers ?? [])], body: Buffer.from(JSON.stringify(accion.cuerpo ?? {})).toString('base64') });
      else if (accion.tipo === 'retener') accion.liberar((otra) => s(etapa === 'Response' ? 'Fetch.continueResponse' : 'Fetch.continueRequest', { requestId: p.requestId }).catch(() => otra?.()));
      else await s(etapa === 'Response' ? 'Fetch.continueResponse' : 'Fetch.continueRequest', { requestId: p.requestId });
    } catch { /* la petición pudo cancelarse (navegación o abort) */ }
  });
  const cuerpoRespuesta = async (requestId) => {
    const r = await s('Fetch.getResponseBody', { requestId });
    return JSON.parse(r.base64Encoded ? Buffer.from(r.body, 'base64').toString('utf8') : r.body);
  };

  const evaluar = async (expression) => (await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  async function esperarVista(expression, paso, intentos = 150) {
    for (let i = 0; i < intentos; i++) {
      if (await evaluar(`!!(${expression})`)) return;
      await esperar(200);
    }
    const ruta = await evaluar('location.pathname');
    const ultimos = red.slice(-4).map((x) => `${x.metodo} ${x.ruta} ${x.status ?? x.fallo}${x.mensaje ? ' ' + x.mensaje : ''}`).join(' | ');
    throw new Error('No se completó el paso ' + paso + ' en ' + ruta + ' · ' + ultimos);
  }
  const boton = (t) => `Array.from(document.querySelectorAll("button")).find(b=>b.innerText.trim().includes(${JSON.stringify(t)}))`;
  const texto = (t) => `document.body.innerText.includes(${JSON.stringify(t)})`;
  async function clic(t, paso) {
    await esperarVista(`!!${boton(t)} && !${boton(t)}.disabled`, paso ?? 'botón ' + t);
    await evaluar(`${boton(t)}.click()`);
  }
  async function cambiar(selector, valor) {
    const ex = 'document.querySelector(' + JSON.stringify(selector) + ')';
    await esperarVista(ex + ' !== null', 'campo ' + selector);
    await evaluar('(()=>{const el=' + ex + ';Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,' +
      JSON.stringify(valor) + ');el.dispatchEvent(new Event(el.tagName==="SELECT"?"change":"input",{bubbles:true}))})()');
  }
  async function subirArchivo(selector, nombre, buffer) {
    const ruta = join(temporal, nombre);
    writeFileSync(ruta, buffer);
    const { root } = await s('DOM.getDocument', { depth: 1 });
    const { nodeId } = await s('DOM.querySelector', { nodeId: root.nodeId, selector });
    await s('DOM.setFileInputFiles', { nodeId, files: [ruta] });
  }
  async function tecla(key, code = key, keyCode) {
    await s('Emulation.setFocusEmulationEnabled', { enabled: true });
    await s('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, ...(key === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}) });
    await s('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  }
  const navegar = (ruta) => s('Page.navigate', { url: origen + ruta });
  async function ingresar(email, password) {
    await navegar('/secretaria');
    await esperarVista('!!document.querySelector("input[type=email]") || !!' + boton('Importación'), 'ingreso o sesión restaurada');
    if (!(await evaluar('!!document.querySelector("input[type=email]")'))) { await clic('Importación', 'pestaña Importación'); return; }
    await cambiar('input[type=email]', email);
    await cambiar('input[type=password]', password);
    await clic('Ingresar');
    await esperarVista('!!document.querySelector(\'a[href="/secretaria"]\') || !!' + boton('Importación'), 'sesión');
    await evaluar('if(location.pathname!=="/secretaria")document.querySelector(\'a[href="/secretaria"]\').click()');
    await clic('Importación', 'pestaña Importación');
  }
  async function cerrar() { chrome.kill(); await web.close(); }
  return { s, red, interceptar, cuerpoRespuesta, evaluar, esperarVista, boton, texto, clic, cambiar, subirArchivo, tecla, navegar, ingresar, cerrar, origen };
}

/** Resumen redactado de una llamada: método, ruta sin IDs, nombres de campos y estado. */
export const redactar = (x) => `${x.metodo} ${x.ruta.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')} campos=${x.campos ? JSON.stringify(x.campos) : "(sin cuerpo)"} → ${x.status ?? x.fallo}`;
