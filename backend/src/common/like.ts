/**
 * SPEC-006 · S09: Prisma traduce `contains`/`startsWith`/`endsWith` a LIKE/ILIKE sin escapar los comodines, así que una
 * búsqueda «%» o «_» anulaba el filtro. El texto del usuario se busca literal: se escapan `\`, `%` y `_` con la barra
 * invertida, que es el carácter de escape por defecto de LIKE en PostgreSQL.
 */
export const literalLike = (texto: string) => texto.replace(/[\\%_]/g, (c) => '\\' + c);
