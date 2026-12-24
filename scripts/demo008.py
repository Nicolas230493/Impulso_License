"""Entorno local persistente de validación. Solo PostgreSQL 16 y loopback."""
import argparse
import fcntl
import hashlib
import json
import os
import re
import secrets
import shutil
import socket
import subprocess as sp
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

from mantovani import BACK, ROOT, crear, docker, exigir, sql, verificar

BASE = Path.home()/'.local/share/impulso-demo008'
VOLUMEN = 'impulso-mantovani-008'
HOST = '127.0.0.1:55458'
DB = 'impulso_mantovani_demo008'
PGDATA = '/var/lib/postgresql/data'
MIGRACIONES = BACK/'prisma/migrations'


def privado(p):
    exigir(p.resolve() == p and p.stat().st_uid == os.getuid() and not p.stat().st_mode & 0o077)


def identificar(cfg):
    exigir(re.fullmatch('[a-f0-9]{64}', cfg['cid']))
    exigir(docker('volume', 'inspect', '-f', '{{index .Labels "mantovani"}}', VOLUMEN).decode() == cfg['marca'])
    montaje = json.loads(docker('inspect', '-f', '{{json .Mounts}}', cfg['cid']))
    exigir(len(montaje) == 1 and montaje[0]['Type'] == 'volume' and montaje[0]['Name'] == VOLUMEN
           and montaje[0]['Destination'] == PGDATA and montaje[0]['RW'])
    exigir(docker('inspect', '-f', '{{index .Config.Labels "mantovani"}}', cfg['cid']).decode() == cfg['marca'])


def listo(cfg, db):
    for _ in range(60):
        try:
            docker('exec', cfg['cid'], 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres')
            verificar(cfg, db, HOST)
            return
        except sp.CalledProcessError:
            time.sleep(1)
    sys.exit('PostgreSQL local no disponible')


def entorno(cfg, db, owner=False):
    exigir(re.fullmatch(DB+'(_copia_[a-f0-9]{8})?', db))
    verificar(cfg, db, HOST)
    def url(rol):
        return f"postgresql://demo_{rol}:{cfg[rol]}@{HOST}/{db}"
    return dict(PATH=os.environ['PATH'], HOME=str(BASE), NODE_ENV='test', MODO='DEMO',
                CONFIRMAR_DESTINO=HOST+'/'+db, DEMO_MARCA=cfg['marca'], DATABASE_URL=url('app'),
                DATABASE_URL_MIGRACIONES=url('owner' if owner else 'app'), PORT='35458',
                COOKIE_SECURE='false', JWT_ACCESS_SECRET=cfg['jwt'], CLAVE_CIFRADO=cfg['cifrado'],
                STORAGE_DIR=str(BASE/db/'storage'), CORS_ORIGINS='http://127.0.0.1:55459',
                TZ='America/Argentina/Cordoba', TS_NODE_PROJECT=str(BACK/'tsconfig.json'),
                PRISMA_HIDE_UPDATE_MESSAGE='1', CHECKPOINT_DISABLE='1')


def ejecutar(args, env, cwd=BASE):
    r = sp.run(args, cwd=cwd, env=env)
    exigir(r.returncode == 0)


def migrar(cfg, db, previo=False):
    env = entorno(cfg, db, True)
    with tempfile.TemporaryDirectory(dir=BASE) as tmp:
        ruta = Path(tmp)
        shutil.copyfile(BACK/'prisma/schema.prisma', ruta/'schema.prisma')
        (ruta/'node_modules').symlink_to(BACK/'node_modules')
        ultima = sorted(MIGRACIONES.glob('*/migration.sql'))[-1].parent.name
        shutil.copytree(MIGRACIONES, ruta/'migrations', ignore=shutil.ignore_patterns(ultima) if previo else None)
        for args in [('validate',), ('migrate', 'deploy'), ('migrate', 'status')]:
            ejecutar([BACK/'node_modules/.bin/prisma', *args], env, ruta)
    sql(cfg, 'REVOKE ALL ON TABLE _prisma_migrations FROM demo_app', db)


def semilla(cfg):
    env = entorno(cfg, DB)
    ejecutar([BACK/'node_modules/.bin/ts-node','--transpile-only',BACK/'prisma/mantovani/main.ts','persistente'], env)


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


def archivos(ruta):
    exigir(ruta.is_dir() and not ruta.is_symlink())
    lista = {}
    for p in sorted(ruta.rglob('*')):
        exigir(not p.is_symlink())
        if p.is_file():
            lista[str(p.relative_to(ruta))] = sha(p)
    return lista


def inventario(cfg, db):
    verificar(cfg, db, HOST)
    # Con los procesos detenidos se comparan contenidos, no solo conteos.
    tablas = sql(cfg, "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1", db).splitlines()
    exigir('_prisma_migrations' in tablas and 'instituciones' in tablas)
    consultas = []
    for t in tablas:
        exigir(re.fullmatch(r'\w+', t))
        consultas.append(f"""SELECT '{t}',count(*),encode(sha256(convert_to(
            coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x))::text,''),'UTF8')),'hex') FROM "{t}" x;""")
    filas = sql(cfg, '\n'.join(consultas), db)
    exigir(sql(cfg,"SELECT count(*) FROM pg_constraint WHERE contype='f' AND NOT convalidated",db)=='0')
    return {t:[int(n),h] for t,n,h in (line.split('|') for line in filas.splitlines())}


def comprobar(carpeta):
    privado(carpeta)
    datos = json.loads((carpeta/'manifest.json').read_text())
    exigir(datos['db'] == DB and datos['sha256'] == sha(carpeta/'datos.dump')
           and datos['adjuntos'] == archivos(carpeta/'storage'))
    return datos


def respaldo(cfg):
    inicio = datetime.now(timezone.utc)
    carpeta = BASE/'copias'/(inicio.strftime('%Y%m%dT%H%M%SZ')+'-'+secrets.token_hex(3))
    carpeta.mkdir(parents=True)
    datos = inventario(cfg, DB)
    adjuntos = archivos(BASE/DB/'storage')
    dump = carpeta/'datos.dump'
    with dump.open('xb') as f:
        sp.run(['docker','--host=unix:///var/run/docker.sock','exec',cfg['cid'],'pg_dump','-Fc','-U','demo_owner',DB],
               stdout=f,check=True)
    shutil.copytree(BASE/DB/'storage', carpeta/'storage')
    exigir(datos == inventario(cfg,DB) and archivos(carpeta/'storage') == adjuntos == archivos(BASE/DB/'storage'))
    v = sql(cfg, 'SHOW server_version', DB)
    info = dict(db=DB, fecha=inicio.isoformat(), postgresql=v, bytes=dump.stat().st_size,
                sha256=sha(dump), tablas=datos, adjuntos=adjuntos)
    exigir(info['bytes'] > 0)
    (carpeta/'manifest.json').write_text(json.dumps(info, indent=2))
    comprobar(carpeta)
    print('Copia verificada', carpeta.name, v, info['bytes'], info['sha256'], len(adjuntos), 'archivos',flush=True)
    return carpeta


def restaurar(cfg, carpeta):
    inicio = time.monotonic()
    info = comprobar(carpeta)
    db = DB+'_copia_'+secrets.token_hex(4)
    sql(cfg, f"CREATE DATABASE {db} OWNER demo_owner; COMMENT ON DATABASE {db} IS '{cfg['marca']}';")
    verificar(cfg, db, HOST)
    exigir(not sql(cfg, "SELECT tablename FROM pg_tables WHERE schemaname='public'", db))
    docker('exec','-i',cfg['cid'],'pg_restore','-1','-U','demo_owner','-d',db,entrada=(carpeta/'datos.dump').read_bytes())
    shutil.copytree(carpeta/'storage',BASE/db/'storage')
    exigir(inventario(cfg,db)==info['tablas'] and archivos(BASE/db/'storage')==info['adjuntos'])
    print('Restauración íntegra',db,len(info['tablas']),'tablas',round(time.monotonic()-inicio,2),'s',flush=True)
    return db


def web(cfg, db, modo):
    env = entorno(cfg,db)
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
        sock.bind(('127.0.0.1',35458))
    api = sp.Popen(['node',BACK/'dist/main.js'],cwd=BASE,env=env,stdout=sp.DEVNULL)
    try:
        with tempfile.TemporaryDirectory(dir=BASE) as perfil:
            ejecutar(['node',BACK/'test/demo008.mjs',modo],dict(env,HOME=perfil))
    finally:
        api.terminate()
        api.wait()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('accion', choices='crear migrar sembrar iniciar apagar encender estado respaldo restaurar probar'.split())
    parser.add_argument('copia', nargs='?')
    args = parser.parse_args()
    op = args.accion
    exigir(os.getenv('MODO')=='DEMO' and os.getenv('CONFIRMAR_DESTINO')==HOST+'/'+DB
           and os.getenv('NODE_ENV','test')=='test' and (op=='restaurar')==bool(args.copia))
    exigir(sp.check_output(['node','-v']).decode().strip()=='v'+(ROOT/'.nvmrc').read_text().strip())
    if op=='crear':
        BASE.mkdir(parents=True)
    privado(BASE)
    lock = (BASE/'operacion.lock').open('a')
    fcntl.flock(lock,fcntl.LOCK_EX | fcntl.LOCK_NB)
    if op=='crear':
        crear(BASE,HOST,DB,VOLUMEN)
        (BASE/DB/'storage').mkdir(parents=True)
        cuentas = BASE/'cuentas.json'
        usuarios = json.loads(cuentas.read_text())
        usuarios['recepcion@example.invalid'] = secrets.token_urlsafe(21)+'aA7'
        cuentas.write_text(json.dumps(usuarios,indent=2))
    cfg = json.loads((BASE/'control.json').read_text())
    identificar(cfg)
    if op=='encender':
        docker('start',cfg['cid'])
    listo(cfg,DB)
    if op=='apagar':
        docker('stop',cfg['cid'])
    elif op in ['crear','migrar']:
        if op=='migrar' and sql(cfg,"SELECT tablename FROM pg_tables WHERE schemaname='public'",DB):
            respaldo(cfg)
        migrar(cfg,DB)
    elif op=='sembrar':
        semilla(cfg)
    elif op=='iniciar':
        web(cfg,DB,'iniciar')
    elif op=='respaldo':
        respaldo(cfg)
    elif op=='restaurar':
        exigir(re.fullmatch(r'\d{8}T\d{6}Z-[a-f0-9]{6}',args.copia))
        restaurar(cfg,BASE/'copias'/args.copia)
    elif op=='probar':
        probar(cfg)
    else:
        print(HOST,DB,VOLUMEN,sql(cfg,'SHOW server_version',DB), 'migraciones',
              sql(cfg,'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL',DB))


if __name__=='__main__':
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(130)
    except BlockingIOError:
        sys.exit('Demo en uso. Detenga primero la web con Ctrl+C.')
    except (OSError,sp.CalledProcessError,ValueError,KeyError) as error:
        sys.exit('Operación incompleta. Revise destino, permisos y archivos. '+type(error).__name__)
