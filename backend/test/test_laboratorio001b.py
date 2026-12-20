import tempfile, unittest
from pathlib import Path
from unittest.mock import Mock, patch
from laboratorio001b import verificar, copiar, verificar_cierre

class Aislamiento(unittest.TestCase):
    def test_marcador_y_destino(self):
        c=dict(user='lic_test',pw='a'*48,port='53210',marca='b'*48)
        db='spec001_test_7'
        url='postgresql://lic_test:'+c['pw']+'@127.0.0.1:53210/'+db
        for a,b in [('lic_test','postgres'),('53210','5432'),('127.0.0.1','example.invalid'),(db,'real'),(db,db+'?host=otro')]:
            with self.assertRaises(RuntimeError):
                verificar(url.replace(a,b),c,db,lambda:self.fail('Conexión inesperada'))
        with self.assertRaises(RuntimeError):
            verificar(url,c,db,lambda:'')
        with self.assertRaises(RuntimeError):
            verificar(url,c,db,lambda:c['marca']+'|'+db+'|lic_test|true|false|false')
        verificar(url,c,db,lambda:c['marca']+'|'+db+'|lic_test|false|false|false')

    def test_lista_positiva(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d).resolve()
            src=root/'backend/src'
            src.mkdir(parents=True)
            (src/'.env.local.ts').write_text('excluir')
            (src/'vista.ts').symlink_to(src/'.env.local.ts')
            (src/'modulo.ts').write_text('permitido')
            copiar(root,root/'destino')
            self.assertEqual([p.name for p in (root/'destino/backend/src').iterdir()],['modulo.ts'])

    @patch('laboratorio001b.time.sleep')
    def test_cierre_asincrono(self, pausa):
        docker = Mock(side_effect=['contenedor', '', ''])
        verificar_cierre(docker, 'prueba')
        pausa.assert_called_once_with(0.25)
        docker.assert_called_with('network', 'ls', '-q', '--filter', 'label=lab=prueba')
        with self.assertRaises(RuntimeError):
            verificar_cierre(Mock(return_value='contenedor'), 'prueba')
        with self.assertRaises(RuntimeError):
            verificar_cierre(Mock(side_effect=['', 'red']), 'prueba')

if __name__=='__main__': unittest.main()

