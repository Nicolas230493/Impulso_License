// Validar primero el destino exacto, luego leer el marcador. Nunca registrar la URL.
module.exports=async function verificar(db){
  const {DATABASE_URL:url,DATABASE_URL_MIGRACIONES:otra,LAB_DB:nombre,LAB_PUERTO:puerto,LAB_MARCA:marca,NODE_ENV}=process.env;
  const exigir=ok=>{if(!ok)throw new Error('Se requiere el laboratorio efímero de SPEC-001B')};
  exigir(NODE_ENV==='test' && /^[a-f0-9]{48}$/.test(marca) && /^spec001_test_\d{1,6}$/.test(nombre));
  exigir(/^\d+$/.test(puerto) && +puerto>1024 && +puerto<=65535 && url===otra);
  exigir(/^postgresql:\/\/lic_test:[a-f0-9]{48}@127\.0\.0\.1:\d+\/spec001_test_\d+$/.test(url));
  exigir(url.endsWith(':'+puerto+'/'+nombre));
  const [r]=await db.$queryRaw`SELECT current_database() AS nombre,shobj_description(d.oid,'pg_database') AS marca
    FROM pg_database d JOIN pg_roles r ON r.oid=d.datdba WHERE d.datname=current_database()
    AND r.rolname=current_user AND current_user='lic_test' AND NOT (rolsuper OR rolcreatedb OR rolcreaterole)`;
  exigir(r?.nombre===nombre && r.marca===marca);
};
