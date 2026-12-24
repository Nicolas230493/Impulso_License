"""Laboratorio local de la guía de carga inicial. Nunca lee .env ni acepta URLs."""
import argparse
import json
import os
from pathlib import Path
import secrets
import re
import shutil
import socket
import subprocess as sp
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
BACK = ROOT / 'backend'
DB = 'impulso_mantovani_demo'
HOST = '127.0.0.1:55449'
DESTINO = f'{HOST}/{DB}'
os.umask(0o077)


def exigir(ok):
    if not ok:
        sys.exit('Destino, configuración o estado no autorizado para la demo.')


def docker(*args, entrada=None, **kw):
    return sp.check_output(['docker', '--host=unix:///var/run/docker.sock', *args],
                           input=entrada, **kw).strip()


def crear(ruta=None, host=HOST, db=DB, volumen=None):
    ruta = ruta or Path(tempfile.mkdtemp(prefix='mantovani-', dir='/tmp'))
    print('Directorio privado de la demo', ruta, flush=True)
    cfg = {k: secrets.token_hex(32) for k in ('marca', 'owner', 'app', 'jwt', 'cifrado')}
    cuentas = {rol+'@example.invalid': secrets.token_urlsafe(20)+'aA7'
               for rol in ('admin', 'secretaria', 'directivo', 'consulta')}
    (ruta/'cuentas.json').write_text(json.dumps(cuentas, indent=2))
    destino = '/var/lib/postgresql/data'
    if volumen:
        exigir(not docker('volume', 'ls', '-q', '--filter', 'name=^'+volumen+'$'))
        docker('volume', 'create', '--label', 'mantovani='+cfg['marca'], volumen)
        opciones = ['--name', volumen, '--mount', 'type=volume,src='+volumen+',dst='+destino]
    else:
        opciones = ['--rm', '--name', 'impulso-mantovani-demo', '--tmpfs', destino]
    cfg['cid'] = docker('run', '-d', *opciones,
        '--label', 'mantovani='+cfg['marca'], '-p', host+':5432',
        '-e', 'POSTGRES_PASSWORD',
        'postgres:16-alpine', env=dict(os.environ, POSTGRES_PASSWORD=secrets.token_hex(32))).decode()
    (ruta/'control.json').write_text(json.dumps(cfg))
    for _ in range(60):
        try:
            docker('exec', cfg['cid'], 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres')
            break
        except sp.CalledProcessError:
            time.sleep(1)
    sql(cfg, f"""
        CREATE ROLE demo_owner LOGIN PASSWORD '{cfg['owner']}';
        CREATE ROLE demo_app LOGIN PASSWORD '{cfg['app']}';
        CREATE DATABASE {db} OWNER demo_owner;
        COMMENT ON DATABASE {db} IS '{cfg['marca']}';
        \\connect {db}
        REVOKE CREATE ON SCHEMA public FROM PUBLIC;
        ALTER DEFAULT PRIVILEGES FOR ROLE demo_owner IN SCHEMA public
            GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO demo_app;
        ALTER DEFAULT PRIVILEGES FOR ROLE demo_owner IN SCHEMA public
            GRANT USAGE,SELECT ON SEQUENCES TO demo_app;
    """)
    return ruta


def sql(cfg, query, db='postgres'):
    return docker('exec', '-i', cfg['cid'], 'psql', '-XAtq', '-U', 'postgres',
                  '-d', db, '-v', 'ON_ERROR_STOP=1', entrada=query.encode()).decode()


def verificar(cfg, db, host=HOST):
    cid = cfg['cid']
    exigir(all(re.fullmatch('[0-9a-f]{64}', cfg[k]) for k in ('cid', 'owner', 'app', 'marca', 'jwt', 'cifrado')))
    exigir(docker('inspect', '-f', '{{index .Config.Labels "mantovani"}}', cid).decode() == cfg['marca'])
    exigir(docker('port', cid, '5432/tcp').decode() == host)
    exigir(sql(cfg, """SELECT shobj_description(oid,'pg_database') FROM pg_database
        WHERE datname=current_database() AND pg_get_userbyid(datdba)='demo_owner'
        AND current_setting('server_version_num')::int/10000=16""", db) == cfg['marca'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('accion', choices=['crear', 'migrar', 'cargar', 'probar', 'iniciar', 'detener'])
    parser.add_argument('directorio', type=Path, nargs='?')
    args = parser.parse_args()
    accion = args.accion
    if (accion == 'crear') != (args.directorio is None):
        parser.error('Indique el directorio privado devuelto por crear solo para las acciones posteriores.')
    exigir(os.getenv('NODE_ENV', 'test') == 'test' and os.getenv('MODO') == 'DEMO'
           and os.getenv('CONFIRMAR_DESTINO') == DESTINO)
    exigir(sp.check_output(['node', '-v']).decode().strip() == 'v'+(ROOT/'.nvmrc').read_text().strip())
    ruta = crear() if accion == 'crear' else args.directorio
    exigir(ruta.resolve() == ruta and ruta.parent == Path('/tmp') and ruta.name.startswith('mantovani-')
           and ruta.stat().st_uid == os.getuid() and ruta.stat().st_mode & 0o077 == 0)
    cfg = json.loads((ruta/'control.json').read_text())
    db = DB
    verificar(cfg, db)
    cid = cfg['cid']
    if accion == 'detener':
        docker('stop', cid)
        return
    if accion in ['probar', 'iniciar']:
        exigir(sql(cfg, """SELECT count(*)=1 AND bool_and(codigo='MANTODEMO' AND cue='220107700')
                    AND EXISTS (SELECT FROM auditoria WHERE accion='DEMO_MANTOVANI_V1')
                    FROM instituciones""", db) == 't')
    if accion == 'probar':
        # Cada ensayo recibe una restauración vacía e independiente.
        db += '_copia_' + secrets.token_hex(4)
        dump = sp.check_output(['docker', '--host=unix:///var/run/docker.sock', 'exec', cid,
                                'pg_dump', '-Fc', '-U', 'demo_owner', DB])
        sql(cfg, f"CREATE DATABASE {db} OWNER demo_owner; COMMENT ON DATABASE {db} IS '{cfg['marca']}';")
        verificar(cfg, db)
        docker('exec', '-i', cid, 'pg_restore', '-1', '-U', 'demo_owner', '-d', db, entrada=dump)
        print('Copia restaurada', db, flush=True)

    def url(rol):
        return f"postgresql://demo_{rol}:{cfg[rol]}@{HOST}/{db}"

    env = dict(PATH=os.environ['PATH'], HOME=str(ruta), NODE_ENV='test', MODO='DEMO',
               CONFIRMAR_DESTINO=HOST+'/'+db, DEMO_MARCA=cfg['marca'], DATABASE_URL=url('app'),
               DATABASE_URL_MIGRACIONES=url('app'), PORT='35449', COOKIE_SECURE='false',
               JWT_ACCESS_SECRET=cfg['jwt'], CLAVE_CIFRADO=cfg['cifrado'], STORAGE_DIR=str(ruta/'storage'),
               CORS_ORIGINS='http://127.0.0.1:55450', CHECKPOINT_DISABLE='1', PRISMA_HIDE_UPDATE_MESSAGE='1',
               TS_NODE_PROJECT=str(BACK/'tsconfig.json'), TZ='America/Argentina/Cordoba')
    if accion in ['crear', 'migrar']:
        exigir(not sql(cfg, "SELECT tablename FROM pg_tables WHERE schemaname='public'", db))
        # Sin archivos de entorno del proyecto, incluso durante generate.
        if not (ruta/'node_modules').exists():
            (ruta/'node_modules').symlink_to(BACK/'node_modules', target_is_directory=True)
        exigir((ruta/'node_modules').resolve() == BACK/'node_modules')
        shutil.copyfile(BACK/'prisma/schema.prisma', ruta/'schema.prisma')
        shutil.copytree(BACK/'prisma/migrations', ruta/'migrations', dirs_exist_ok=True)
        for args in (['validate'], ['generate'], ['migrate', 'deploy'], ['migrate', 'status']):
            sp.run([BACK/'node_modules/.bin/prisma', *args], cwd=ruta,
                   env=dict(env, DATABASE_URL_MIGRACIONES=url('owner')), check=True)
        sql(cfg, 'REVOKE ALL ON TABLE _prisma_migrations FROM demo_app', db)
        return
    if accion in ['cargar', 'probar']:
        sp.run([BACK/'node_modules/.bin/ts-node', '--transpile-only', BACK/'prisma/mantovani/main.ts', accion],
               cwd=ruta, env=env, check=True)
    if accion in ['iniciar', 'probar']:
        with socket.socket() as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind(("127.0.0.1", 35449))
        api = sp.Popen(['node', BACK/'dist/main.js'], cwd=ruta, env=env, stdout=sp.DEVNULL)
        try:
            with tempfile.TemporaryDirectory(dir=ruta) as perfil:
                sp.run(['node', BACK/'test/mantovani.mjs', accion], cwd=ruta,
                       env=dict(env, HOME=perfil), check=True)
        finally:
            api.terminate()
            api.wait()


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
    except sp.CalledProcessError as e:
        sys.exit(f'Falló el paso {Path(e.cmd[0]).name} ({e.returncode}).')
