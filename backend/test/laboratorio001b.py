"""Laboratorio de SPEC-001B. No recibe URL de base ni contraseñas del operador."""
import os, sys, json, secrets, subprocess as sp, time, re, shutil, hashlib
from pathlib import Path

def exigir(cond):
    if not cond:
        raise RuntimeError("Destino o archivo no autorizado")

def permitido(p):
    return not any(re.search(r'(^\.env|^\.cache$|^uploads?$|^logs?$|^dumps?$|^\.git$|\.(pem|key|pfx|p12|crt|der|log|dump|bak|tsbuildinfo)$)', x, re.I) for x in p.parts)

def copiar(root, dst, deps=False):
    archivos = ['.gitignore','README.md','.github/workflows/ci.yml','docker-compose.yml','docker-compose.override.yml',
                'deploy/nginx/edulicencias.conf','package.json','backend/prisma/schema.prisma','backend/nest-cli.json','backend/tsconfig.build.json',
                'frontend/index.html','frontend/vite.config.ts','backend/prisma/datos/nomenclador-647e-2026.xlsx',
                'backend/prisma/datos/mapeo-tipos-anteriores.json','backend/prisma/migrations/migration_lock.toml']
    for app in ('frontend','backend'):
        archivos += [app+'/'+x for x in ('tsconfig.json','package.json','package-lock.json')]
    for pat in ('backend/src/**/*.ts','frontend/src/**/*.ts','frontend/src/**/*.tsx','frontend/src/**/*.css',
                'backend/prisma/*.ts','backend/prisma/migrations/*/migration.sql','backend/test/*.mjs','backend/test/*.cjs'):
        archivos += [str(x.relative_to(root)) for x in root.glob(pat)]
    for rel in archivos:
        f = root/rel
        if not permitido(Path(rel)) or not f.is_file() or f.resolve()!=f: continue
        out=dst/rel
        exigir(out.resolve()==out)
        out.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(f,out)
    if deps:
        for app in ('backend','frontend'):
            orig=root/app/'node_modules'
            exigir(orig.resolve()==orig)
            target=dst/app/'node_modules'
            sp.run(['rsync','-rt','--no-links','--quiet','--exclude=.env*','--exclude=.cache','--exclude=.vite',
                    '--exclude=*.log','--exclude=*.pem','--exclude=*.crt','--exclude=*.key','--exclude=*.p12',
                    '--exclude=*.pfx','--exclude=*.der','--exclude=*.dump','--exclude=*.bak','--exclude=*.sql',
                    '--exclude=uploads','--exclude=logs','--exclude=dumps','--include=*/',
                    *['--include=*.'+x for x in 'js afm cjs mjs node ts cts mts json wasm css prisma so exe jsx tsx'.split()],
                    '--include=schema-engine-*','--include=.ts-jest-digest','--include=esbuild','--include=tsc','--exclude=*',str(orig)+'/',str(target)+'/'],check=True)
            for b in (orig/'.bin').iterdir():
                if b.is_symlink() and b.resolve().is_relative_to(orig):
                    t=target/b.resolve().relative_to(orig)
                    if t.is_file():
                        t.chmod(0o700)
                        (target/'.bin'/b.name).symlink_to(os.path.relpath(t,target/'.bin'))
            for t in [*target.glob('@prisma/engines/schema-engine-*'),*target.glob('@esbuild/*/bin/esbuild')]:
                t.chmod(0o700)

def verificar(url, conf, db, comprobar):
    exigir(re.fullmatch(r'spec001_test_[0-9]{1,6}', db))
    exigir(re.fullmatch('[a-f0-9]{48}',conf['pw']) and re.fullmatch('[0-9]{4,5}',conf['port']))
    exigir(conf['user']=='lic_test' and 1024<int(conf['port'])<=65535 and re.fullmatch('[a-f0-9]{48}',conf['marca']))
    exigir(url==f"postgresql://lic_test:{conf['pw']}@127.0.0.1:{conf['port']}/{db}")
    exigir(comprobar()==conf['marca']+'|'+db+'|lic_test|false|false|false')

def verificar_cierre(docker, marca):
    # Docker puede devolver el control de stop antes de retirar el contenedor --rm.
    for intento in range(41):
        if not docker('ps','-aq','--filter','label=lab='+marca):
            exigir(not docker('network','ls','-q','--filter','label=lab='+marca))
            return
        if intento < 40:
            time.sleep(0.25)
    raise RuntimeError('Sigue presente un contenedor del laboratorio')

def lab():
    os.umask(0o077)
    base=Path.cwd().resolve()
    exigir(base.parent==Path('/tmp') and base.name.startswith('lic001b.') and base.stat().st_mode & 0o077==0)
    exigir(base.stat().st_uid==os.getuid() and re.fullmatch(r'lic001b\.[a-zA-Z0-9]+',base.name))
    os.environ.clear()
    os.environ.update(HOME=str(base),PATH='/usr/bin:/bin',LANG='C.UTF-8')
    op=sys.argv[1]
    root=base/'repo'
    docker=lambda *args,**kw: sp.check_output(['docker',*args],text=True,**kw).strip()
    name='lic001b-'+base.name.split('.')[1].lower()
    cfg=base/'control.json'
    exigir(not cfg.is_symlink() and not root.is_symlink())
    if op=='copiar':
        copiar(Path(sys.argv[2]).resolve(),root,not (root/'backend/node_modules').exists())
        return
    if op=='crear':
        exigir(not cfg.exists())
        marca=secrets.token_hex(24)
        docker('network','create','--label','lab='+marca,name)
        cid=docker('run','--rm','-d','--label','lab='+marca,'--network',name,'--name',name,'--tmpfs','/var/lib/postgresql/data',
            '-e','POSTGRES_PASSWORD='+secrets.token_hex(32),'-p','127.0.0.1::5432','postgres:16-alpine')
        port=docker('port',cid,'5432/tcp').split(':')[1]
        c=dict(cid=cid,port=port,marca=marca,user='lic_test',pw=secrets.token_hex(24))
        cfg.write_text(json.dumps(c))
        for i in range(60):
            if sp.run(['docker','exec',cid,'pg_isready','-h','127.0.0.1','-U','postgres'],stdout=sp.DEVNULL).returncode==0: break
            time.sleep(1)
        docker('exec','-i',cid,'psql','-X','-U','postgres','-v','ON_ERROR_STOP=1',input="CREATE ROLE lic_test LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '"+c['pw']+"';")
        return
    c=json.loads(cfg.read_text())
    cid=c['cid']
    exigir(re.fullmatch('[0-9a-f]{64}',cid) and re.fullmatch('[0-9a-f]{48}',c['marca']))
    exigir(docker('inspect','-f','{{index .Config.Labels "lab"}}',cid)==c['marca'])
    exigir(docker('port',cid,'5432/tcp')=='127.0.0.1:'+c['port'])
    if op=='cerrar':
        docker('stop',cid)
        exigir(docker('network','inspect','-f','{{index .Labels "lab"}}',name)==c['marca'])
        docker('network','rm',name)
        verificar_cierre(docker, c['marca'])
        print('Contenedor y red eliminados')
        return
    db='spec001_test_'+sys.argv[2]
    exigir(re.fullmatch(r'spec001_test_[0-9]{1,6}',db))
    if op=='nueva':
        docker('exec',cid,'createdb','-U','postgres','-O','lic_test',db)
        docker('exec',cid,'psql','-X','-U','postgres','-c',f"COMMENT ON DATABASE {db} IS '{c['marca']}'")
    url=f"postgresql://lic_test:{c['pw']}@127.0.0.1:{c['port']}/{db}"
    def sql(q):
        return docker('exec','-i',cid,'psql','-XAtq','-U','lic_test','-d',db,'-v','ON_ERROR_STOP=1',input=q)
    verificar(url,c,db,lambda:sql("""SELECT shobj_description(d.oid,'pg_database'),current_database(),current_user,
        rolsuper::text,rolcreatedb::text,rolcreaterole::text FROM pg_database d, pg_roles r
        WHERE d.datname=current_database() AND r.rolname=current_user AND d.datdba=r.oid"""))
    if op=='nueva':return
    if op=='sql':
        try:
            print(sql(sys.stdin.read()))
        except sp.CalledProcessError:
            sys.exit(1)
        return
    if op=='backup':
        with (base/'backup').open('xb') as out:sp.run(['docker','exec',cid,'pg_dump','-Fc','-U','lic_test',db],stdout=out,check=True)
        return
    if op=='restaurar':
        exigir(not sql("SELECT to_regclass('public.docentes')"))
        with (base/'backup').open('rb') as inp:sp.run(['docker','exec','-i',cid,'pg_restore','--exit-on-error','--single-transaction','-U','lic_test','-d',db],stdin=inp,check=True)
        return
    exigir(op in ['backend','frontend'])
    exigir(1<=int(sys.argv[2])<=30000)
    port=str(32100+int(sys.argv[2]))
    seed=hashlib.sha256((db+c['marca']).encode()).hexdigest()
    env=dict(HOME=str(base),PATH=f"{base}/node_modules/node-linux-x64/bin:{root/op}/node_modules/.bin:/usr/bin:/bin",
       DATABASE_URL=url,DATABASE_URL_MIGRACIONES=url,JWT_ACCESS_SECRET=secrets.token_hex(32),
       CLAVE_CIFRADO=secrets.token_hex(32),SEED_ADMIN_PASSWORD='Aa!'+seed[:24]+'7',NODE_ENV='test',COOKIE_SECURE='false',
       LAB_MARCA=c['marca'],LAB_DB=db,LAB_PUERTO=c['port'],
       STORAGE_DIR=str(base/('storage-'+db)),PORT=port,API_URL='http://127.0.0.1:'+port+'/api',CORS_ORIGINS='http://localhost:5173',
       PRISMA_HIDE_UPDATE_MESSAGE='1',CHECKPOINT_DISABLE='1',TZ='America/Argentina/Buenos_Aires')
    exigir((base/'node_modules/node-linux-x64/bin/node').is_file())
    exigir(not any((root/op).glob('.env*')) and not any((root/op/'prisma').glob('.env*')))
    os.chdir(root/op)
    os.execvpe(sys.argv[3],sys.argv[3:],env)

if __name__=='__main__': lab()

