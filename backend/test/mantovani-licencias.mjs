import assert from 'node:assert/strict';

export async function comprobarTipo({ navegar, esperarVista, evaluar, cambiar, clic, boton, texto }) {
  await navegar('/solicitudes/nueva');
  const tipo = 'document.querySelector("select[name=tipoLicenciaId]")';
  await esperarVista(`${tipo}?.value && ${tipo}.selectedOptions[0].textContent === "Solo simulación · NO OFICIAL"`, 'tipo de simulación');
  assert.equal(await evaluar(`[...${tipo}.options].filter(o => o.value).length`), 1);
  const tipoId = await evaluar(`${tipo}.value`);
  const docente = '[...document.querySelectorAll("select[name=docenteId] option")].find(o => o.textContent.includes("DEMO-0001"))?.value';
  await esperarVista(docente, 'docente de prueba');
  await cambiar('select[name=docenteId]', await evaluar(docente));
  await cambiar('input[name=fechaDesde]', '2026-04-20');
  await cambiar('input[name=fechaHasta]', '2026-04-21');
  const cargo = 'document.querySelector("input[name=designacionIds]")';
  await esperarVista(cargo, 'designación');
  await evaluar(`${cargo}.click()`);
  await clic('Guardar borrador');
  await esperarVista(texto('Esta licencia de prueba solo admite borradores'), 'detalle de simulación');
  assert.equal(await evaluar(`!!${boton('Presentar')}`), false);
  await clic('Editar');
  await esperarVista(`${tipo}?.value === ${JSON.stringify(tipoId)}`, 'tipo al editar');
  await cambiar('input[name=fechaHasta]', '2026-04-22');
  await clic('Guardar borrador');
  await esperarVista(texto('Esta licencia de prueba solo admite borradores'), 'borrador editado');
  console.log('Chrome OK · tipo de licencia de simulación, alta y edición sin presentación');
}
