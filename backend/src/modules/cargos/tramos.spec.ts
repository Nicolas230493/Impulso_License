import { tramoDelDia, segmentar, ambiguo, Fuente } from './tramos';
const d=(s:string)=>new Date(s+'T00:00:00Z');
const periodo=(id:string,a:string,b:string|null,horas=12):Fuente=>({
  id,alta:d(a),baja:b?d(b):null,revista:horas===12?'INTERINO':'TITULAR',horas,revision:1,ofertaId:null,
  contexto:{cargo:'Docencia',tipo:'HORAS_CATEDRA'},
});
const marzo=[periodo('a','2024-03-01','2024-03-15'),periodo('b','2024-03-16',null,18)];
const proyectar=(a:string,b:string,fuentes=marzo)=>segmentar(d(a),d(b),fuentes);
test('B01/B07 dos atributos, una cobertura de once días por vínculo',()=>{
  const t=proyectar('2024-03-10','2024-03-20',[...marzo].reverse());
  expect(t.map(x=>[x.dias,x.revista,x.horas])).toEqual([[6,'INTERINO',12],[5,'TITULAR',18]]);
  expect(ambiguo(t)).toBe(true);
  expect(t.reduce((n,p)=>n+p.dias,0)).toBe(11);
});
test('B02/B03 conserva el corte aun con atributos iguales',()=>{
  expect(proyectar('2024-03-15','2024-03-15')[0].dias).toBe(1);
  const t=proyectar('2024-03-15','2024-03-16',[marzo[0],{...marzo[1],revista:'INTERINO',horas:12}]);
  expect(t.map(p=>p.dias)).toEqual([1,1]);
  expect(ambiguo(t)).toBe(false);
});
test('B04/B05 bisiesto, cruce de año, mes y extremo abierto',()=>{
  const f=[periodo('c','2023-12-31',null)];
  expect(proyectar('2023-12-31','2024-03-01',f)[0].dias).toBe(62);
  expect(proyectar('2024-02-01','2024-02-29',f)[0].dias).toBe(29);
});
test('B06 la falta de cobertura, contradicción y dato heredado son explícitos',()=>{
  expect(proyectar('2024-03-14','2024-03-20',[marzo[1]])[0].pendiente).toBe('SIN_COBERTURA');
  expect(proyectar('2024-03-14','2024-03-20',[...marzo,periodo('c','2024-03-15','2024-03-18')])[1].pendiente).toBe('SOLAPAMIENTO');
  expect(proyectar('2024-03-14','2024-03-14',[{...marzo[0],contexto:{fuente:'legacy'}}])[0].revista).toBeNull();
});

test('B04 la ventana conserva solo la parte de febrero con cambio de período',()=>{
  const f=[periodo('a','2023-12-31','2024-02-28'),periodo('b','2024-02-29','2024-03-12')];
  expect(proyectar('2024-02-01','2024-02-29',f).map(t=>t.dias)).toEqual([28,1]);
});
test('B06 rechaza fechas invertidas y ventanas excesivas',()=>{
  expect(()=>proyectar('2024-03-20','2024-03-19')).toThrow();
  expect(()=>proyectar('1900-01-01','2024-03-19')).toThrow();
});

test('La jornada coincide con la segmentación para altas, bajas, huecos y solapamientos', () => {
  const extra = periodo('c', '2024-03-15', '2024-03-16');
  for (const fecha of ['2024-02-29', '2024-03-01', '2024-03-15', '2024-03-16', '2024-03-17']) {
    for (const fuentes of [marzo, [...marzo, extra], [extra]]) {
      expect(tramoDelDia(d(fecha), fuentes)).toEqual(proyectar(fecha, fecha, fuentes)[0]);
    }
  }
  expect(() => tramoDelDia(d('2024-03-01'), [periodo('z', '2024-03-15', '2024-03-01')])).toThrow();
});
