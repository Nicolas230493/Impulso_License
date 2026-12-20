import { Asistencia, Feriado } from '@prisma/client';
import { dia, excluidos, paraLicencia, ventana } from './calendario';
import { duracion, validarFranjas } from './horario';
import { clasificar, totales } from './obligaciones';
import { diasEnUnidad } from '../nomenclador/calculo';

const fecha=(n:number)=>new Date(Date.UTC(2026,2,n));
const asueto={id:'general',activo:true,fecha:fecha(2),fechaHasta:fecha(4),prioridad:0,lectivo:false,administrativo:false,tipo:'ASUETO',version:1} as Feriado;
const sede={...asueto,id:'sede',sedeId:'s',tipo:'EXCEPCION' as const,administrativo:true};
describe('Calendario por ámbito',()=>{
  it('recorta a la ventana y deduplica los solapes',()=>{
    expect([...excluidos([asueto,asueto],fecha(3),fecha(5))]).toEqual(['2026-03-03','2026-03-04']);
  });
  it('expone el empate contradictorio y aplica una prioridad explícita solo en su sede',()=>{
    expect(dia([asueto,sede],fecha(2),'s').conflicto).toBe(true);
    expect(()=>excluidos([asueto,sede],fecha(2),fecha(2),'s')).toThrow();
    expect(dia([asueto,{...sede,prioridad:1}],fecha(2),'s')).toMatchObject({administrativo:true,lectivo:false,conflicto:false});
    expect(dia([asueto,sede],fecha(2),'otra').administrativo).toBe(false);
  });
  it('el cómputo corrido no depende de una excepción contradictoria',()=>{
    const cal=paraLicencia([asueto,sede],fecha(2),fecha(4),[{sedeId:'s',ediciones:[],horarios:[]}],'CORRIDOS');
    expect(diasEnUnidad('CORRIDOS',fecha(2),fecha(4),cal)).toBe(3);
  });
  it('no sustituye horarios ausentes por lunes a viernes',()=>{
    expect(()=>paraLicencia([],fecha(2),fecha(4),[{sedeId:null,ediciones:[],horarios:[]}],'LABORABLES')).toThrow();
  });
  it.each([['2026-02-29','2026-03-01'],['2026-04-02','2026-04-01'],['2026-01-01','2028-01-01']])('rechaza %s a %s',(a,b)=>expect(()=>ventana(a,b)).toThrow());
});
describe('Hechos y obligaciones',()=>{
  it('detecta solapamientos al pasar de domingo a lunes y admite extremos contiguos',()=>{
    const h={diaSemana:7,horaDesde:'23:30',horaHasta:'01:00'};
    expect(duracion(h)).toBe(90);
    expect(()=>validarFranjas([h,{diaSemana:1,horaDesde:'00:59',horaHasta:'02:00'}])).toThrow();
    expect(()=>validarFranjas([h,{diaSemana:1,horaDesde:'01:00',horaHasta:'02:00'}])).not.toThrow();
  });
  it('distingue pendiente y suspensión sin fabricar ausencias',()=>{
    expect(clasificar(null,false,true,[])).toBe('PENDIENTE_DE_REGISTRO');
    expect(clasificar(null,false,false,[])).toBe('NO_APLICA');
  });
  it('preserva el hecho aunque se autorice una licencia',()=>{
    const r={estado:'PRESENTE'} as Asistencia;
    const conflictos:string[]=[];
    expect(clasificar(r,true,true,conflictos)).toBe('LICENCIA');
    expect(conflictos).toHaveLength(1);
    expect(clasificar(r,false,true,[])).toBe('PRESENTE');
  });
  it('no inventa porcentajes sin denominador',()=>{
    expect(totales([])).toMatchObject({denominador:0,ausentismo:null,cobertura:null});
  });
});
