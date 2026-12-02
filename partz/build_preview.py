"""Gera um único HTML (app.js embutido, sem service worker) para prévia.

Uso: python3 partz/build_preview.py SAIDA.html
"""
import os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
html = open(os.path.join(HERE, 'index.html'), encoding='utf8').read()
js = open(os.path.join(HERE, 'app.js'), encoding='utf8').read()
html = re.sub(r'<!--PWA-->.*?<!--/PWA-->', '', html, flags=re.S)
for pat in [r'<!doctype html>\s*', r'<html[^>]*>\s*', r'</?head>\s*', r'<body>\s*', r'</body>\s*', r'</html>\s*',
            r'<meta charset="utf-8">\s*', r'<meta name="viewport"[^>]*>\s*']:
    html = re.sub(pat, '', html, flags=re.I)
html = html.replace('<script src="firebase-config.js"></script>\n', '')  # prévia sempre em modo demonstração
html = html.replace('<script src="app.js"></script>', '<script>window.PARTZ_NO_SW=true;\n' + js.replace('</script', '<\\/script') + '\n</script>')
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'partz-preview.html')
open(out, 'w', encoding='utf8').write(html)
print('ok', out, len(html))
