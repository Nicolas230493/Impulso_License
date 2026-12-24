import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { destino } from './base';

test('Destino cerrado antes de crear el cliente Prisma',()=>{
  const anterior = process.env;
  const aleatorio = ()=>randomBytes(32).toString('hex');
  const base = 'impulso_mantovani_demo';
  const host = '127.0.0.1:55449/';
  const caso = (nombre=base,servidor=host)=>{
    const url = 'postgresql://demo_app:'+aleatorio()+'@'+servidor+nombre;
    return {NODE_ENV:'test',MODO:'DEMO',CONFIRMAR_DESTINO:servidor+nombre,DEMO_MARCA:aleatorio(),
      DATABASE_URL:url,DATABASE_URL_MIGRACIONES:url};
  };
  try {
    const valido = caso();
    process.env = valido;
    assert.equal(destino(false),base);
    assert.throws(()=>destino(true));
    for (const cambio of [{NODE_ENV:'production'},{MODO:''},{DEMO_MARCA:''},{CONFIRMAR_DESTINO:''},
      {DATABASE_URL_MIGRACIONES:''},caso('otra'),caso(base,'localhost:55449/'),
      caso(base,'127.0.0.1:5433/'),caso(base,'example.invalid:55449/'),caso(base+'?schema=otro')]) {
      process.env = {...valido,...cambio};
      assert.throws(()=>destino(false));
    }
    const copia = base+'_copia_abc123de';
    process.env = caso(copia);
    assert.throws(()=>destino(false));
    assert.equal(destino(true),copia);
  } finally {
    process.env = anterior;
  }
});
