/**
 * Primer ingreso de los usuarios del seed (y de los creados por un administrador): quedan con
 * `debeCambiarPassword = true` y la API responde 403 a todo salvo el cambio de contraseña.
 *
 * Para que las pruebas sigan usando SEED_ADMIN_PASSWORD, se cambia la contraseña a una temporal y se vuelve a la
 * original (la API rechaza repetir la actual, pero no guarda historial). Cada cambio revoca las sesiones, así que
 * después hay que volver a iniciar sesión.
 *
 * `req(token, method, path, body)` es el helper de cada archivo de prueba.
 */
import { randomBytes } from 'node:crypto';

export async function completarPrimerIngreso(req, email, password, token) {
  const temporal = `Temporal${randomBytes(9).toString('base64url')}aA1`;
  const cambiar = async (tk, actual, nueva) => {
    const r = await req(tk, 'POST', '/auth/cambiar-password', { actual, nueva });
    if (r.status !== 204) throw new Error(`cambio de contraseña de ${email}: ${r.status} ${JSON.stringify(r.data)}`);
  };
  await cambiar(token, password, temporal);
  const r = await req(null, 'POST', '/auth/login', { email, password: temporal });
  if (r.status !== 200) throw new Error(`login temporal ${email}: ${r.status} ${JSON.stringify(r.data)}`);
  await cambiar(r.data.accessToken, temporal, password);
}

/** Inicia sesión; si la cuenta tiene el cambio de contraseña pendiente, lo completa y vuelve a iniciar sesión. */
export async function loginCompleto(req, email, password) {
  let r = await req(null, 'POST', '/auth/login', { email, password });
  if (r.status === 200 && r.data.usuario?.debeCambiarPassword) {
    await completarPrimerIngreso(req, email, password, r.data.accessToken);
    r = await req(null, 'POST', '/auth/login', { email, password });
  }
  if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.data)}`);
  return r;
}
