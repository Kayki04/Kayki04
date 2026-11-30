"""Gera os arquivos da marca Partz (SVG) nesta pasta.

Uso: python3 partz/brand/make_brand.py
Os PNGs são gerados a partir destes SVGs (ver README.md desta pasta).
"""
import os
HERE = os.path.dirname(os.path.abspath(__file__))
YEL, INK, WHITE = '#FFC20E', '#12141A', '#FFFFFF'

# Letras desenhadas em grade de 100 de altura, traço 22, inclinadas 12°.
Z_PTS = '0,0 70,0 70,22 40,50 66,50 36,78 70,78 70,100 0,100 0,78 30,50 4,50 34,22 0,22'

def letters(color):
    return (f'<g fill="none" stroke="{color}" stroke-width="22" stroke-linejoin="miter">'
            '<path d="M11 100V11H55V52H11"/>'                 # P
            '<path d="M93 100V11H137V100M93 60H137"/>'        # A
            '<path d="M175 100V11H219V52H175"/>'              # R (bojo)
            '<path d="M245 11H315M280 11V100"/></g>'          # T
            f'<polygon fill="{color}" points="196,63 220,63 232,100 208,100"/>')  # perna do R

def wordmark(letter_color, z_color):
    return (f'<g transform="skewX(-12)">{letters(letter_color)}'
            f'<polygon fill="{z_color}" transform="translate(328 0)" points="{Z_PTS}"/></g>')

def hexagon(cx, cy, r, fill, round_w):
    k = 0.8660254
    rr = r - round_w / 2
    pts = [(cx, cy - rr), (cx + k * rr, cy - rr / 2), (cx + k * rr, cy + rr / 2), (cx, cy + rr), (cx - k * rr, cy + rr / 2), (cx - k * rr, cy - rr / 2)]
    p = ' '.join(f'{x:.2f},{y:.2f}' for x, y in pts)
    return f'<polygon fill="{fill}" stroke="{fill}" stroke-width="{round_w:.2f}" stroke-linejoin="round" points="{p}"/>'

def symbol(cx, cy, r, hex_fill=YEL, z_fill=INK):
    s = 1.18 * r / 102
    return hexagon(cx, cy, r, hex_fill, 14 * r / 102) + \
        f'<g transform="translate({cx:.2f} {cy:.2f}) skewX(-12) scale({s:.4f}) translate(-35 -50)"><polygon fill="{z_fill}" points="{Z_PTS}"/></g>'

def svg(vb, body, title, bg=None):
    w, h = vb.split()[2:]
    rect = f'<rect x="{vb.split()[0]}" y="{vb.split()[1]}" width="{w}" height="{h}" fill="{bg}"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" role="img" aria-label="{title}"><title>{title}</title>{rect}{body}</svg>\n'

files = {
    # logo principal, para fundo escuro (transparente)
    'partz-logo-fundo-escuro.svg': svg('-22 0 420 100', wordmark(WHITE, YEL), 'Partz'),
    # versões de uma cor só (carimbo, adesivo, bordado, nota fiscal)
    'partz-logo-grafite.svg': svg('-22 0 420 100', wordmark(INK, INK), 'Partz'),
    'partz-logo-branco.svg': svg('-22 0 420 100', wordmark(WHITE, WHITE), 'Partz'),
    # versão com símbolo, para fundo claro
    'partz-logo-fundo-claro.svg': svg('0 0 556 120', symbol(56, 60, 58) + f'<g transform="translate(158 10)">{wordmark(INK, INK)}</g>', 'Partz'),
    'partz-logo-com-simbolo-escuro.svg': svg('0 0 556 120', symbol(56, 60, 58) + f'<g transform="translate(158 10)">{wordmark(WHITE, YEL)}</g>', 'Partz'),
    # símbolo sozinho
    'partz-simbolo.svg': svg('0 0 240 240', symbol(120, 120, 108), 'Partz'),
    # ícone do app / foto de perfil: fundo grafite
    'partz-icone.svg': svg('0 0 512 512', f'<rect width="512" height="512" rx="112" fill="{INK}"/>' + symbol(256, 256, 190), 'Partz'),
    'partz-perfil.svg': svg('0 0 1080 1080', f'<rect width="1080" height="1080" fill="{INK}"/>' + symbol(540, 540, 330), 'Partz'),
    'partz-icone-maskable.svg': svg('0 0 512 512', f'<rect width="512" height="512" fill="{INK}"/>' + symbol(256, 256, 150), 'Partz'),
}
for name, content in files.items():
    open(os.path.join(HERE, name), 'w', encoding='utf8').write(content)
print('ok', len(files), 'arquivos')
