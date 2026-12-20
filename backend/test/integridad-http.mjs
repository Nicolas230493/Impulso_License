import assert from 'node:assert/strict';
import { loginCompleto } from './primer-ingreso.mjs';

const base = process.env.API_URL;
assert.equal(process.env.NODE_ENV, 'test');
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/spec001_test_\d+$/);
const req = async (token, method, path, body) => {
  const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'EduLicencias' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
  return { status: r.status, data: r.status===204 ? null : await r.json() };
};
const login = await loginCompleto(req, 'secretaria@demo.edu.ar', process.env.SEED_ADMIN_PASSWORD);
const token = login.data.accessToken;
const lista = await req(token, 'GET', '/designaciones?corte=1996-03-01&activas=true');
assert.equal(lista.status, 200);
const d = lista.data.find(g => g.fechaDesde.startsWith('1996-02-29'));
assert(d);
const url = '/designaciones/' + d.id + '/periodos';
const periodo = {alta:'1996-04-15',baja:'1996-04-10',revista:'TITULAR',horas:2};
assert.equal((await req(token, 'POST', url, periodo)).status, 400);
assert.equal((await req(token, 'POST', url, {...periodo,baja:'1996-04-19'})).status,409);
assert.equal((await req(token, 'POST', url, {...periodo,baja:'1996-04-19',omitir:true})).status,400);
assert.equal((await req(token,'DELETE',url+'/'+d.periodos[0].id)).status,403);
assert.equal((await req(token,'GET','/designaciones?corte=2023-02-29')).status,400);
assert.equal((await req(token,'POST','/designaciones/excepciones/'+d.docenteId,{desde:'1998-01-01',hasta:'1998-01-31',motivo:'Prueba'})).status,403);
const carga = await req(token,'GET','/designaciones/carga/'+d.docenteId+'?desde=1997-01-01&hasta=1997-12-31');
assert.equal(carga.data.maximo,33);
console.log('HTTP T02 T03 T05 T06 T09 T10 OK');

