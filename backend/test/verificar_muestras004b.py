"""D4B-20/26. Ejecutar en el laboratorio tras documentos004.cjs --muestras con Poppler."""
from collections import Counter
import json
from pathlib import Path
import re
import subprocess

directorio = Path.cwd() / 'muestras004'


def comprobar(condicion, mensaje):
    if not condicion:
        raise AssertionError(mensaje)


def paginas(nombre):
    texto = subprocess.check_output(
        ['pdftotext', '-layout', '-enc', 'UTF-8', directorio / (nombre + '.pdf'), '-'],
        encoding='utf-8',
    )
    hojas = [hoja for hoja in texto.split('\f') if hoja.strip()]
    comprobar(hojas and all('MUESTRA — DATOS FICTICIOS — NO OFICIAL' in h for h in hojas),
              f'{nombre} sin marca de prueba en todas las páginas')
    return hojas


def verificar():
    enero, = paginas('IL-02-enero-folio-1')
    filas = json.loads((directorio / 'snapshot-IL-02-enero.json').read_text(encoding='utf-8'))['filas']
    tabla = enero.split('Observaciones:')[0]
    registros = re.split(r'(?m)(?=^\d{7,8}\s)', tabla)[1:]
    comprobar(len(registros) == len(filas) == 4, 'Cantidad de filas IL-02')
    for numero, (fila, registro) in enumerate(zip(filas, registros), 1):
        # Con -layout las líneas de continuación intercalan columnas. Comparar por fila
        # incluyendo la multiplicidad de palabras y fechas coincidentes.
        esperadas = Counter(p for k, valor in fila.items() if k != 'solicitudId' for p in valor.split())
        comprobar(Counter(registro.split()) == esperadas, f'IL-02 distinto al snapshot en fila {numero}')

    febrero, = paginas('IL-02-febrero-sin-novedades-BORRADOR')
    comprobar('BORRADOR' in febrero and 'Sin novedades en el mes' in febrero
              and all(f['dni'] not in febrero for f in filas), 'Borrador de febrero')
    il1, = paginas('IL-01-enero')
    for fechas in ['05/01/26 09/01/26 07/01/26', '08/01/26 09/01/26 09/01/26']:
        comprobar(fechas in ' '.join(il1.split()), 'Períodos de RM y del establecimiento')

    largas = paginas('IL-02-muestra-37-filas')
    comprobar(len(largas) > 1, 'Falta probar el salto de página')
    for numero, hoja in enumerate(largas, 1):
        comprobar(all(c in hoja for c in ['Documento', 'Instrumento', 'Hasta', 'Firma y sello',
                                          f'Hoja {numero} de {len(largas)}']), 'Encabezado o pie IL-02')
    texto = '\n'.join(largas)
    ids = re.findall(r'(?m)^\d{8}(?=\s)', texto)
    comprobar(ids == [str(20000000 + i * 7919) for i in range(37)], 'DNI faltante, repetido o fuera de orden')
    comprobar(texto.count('líneas sin cortar') == 8 and texto.count('«Ü» & <b>') == 29, 'Nombre recortado')

    baja, = paginas('constancia-baja')
    comprobar(all(c in baja for c in ['Titular', '01/03/2024', '20/12/2025']), 'Período de baja')
    comprobar('Folio N° 1/2026' in paginas('constancia-folio-1')[0], 'Folio de constancia')
    personal, = paginas('planilla-personal')
    comprobar('Totales Pend. Pend.' in ' '.join(personal.split()), 'Calendario incompleto')
    print('D4B-20/26 PDF OK')


if __name__ == '__main__':
    verificar()
