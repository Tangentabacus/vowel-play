"""Renders public/apple-touch-icon.png (Sprocket's face) with no dependencies.

    python tools/make-icon.py
"""
import math, struct, zlib, os

N, SS = 180, 3            # output size, supersampling factor
W = N * SS

def rrect(x, y, w, h, r):
    def inside(px, py):
        if not (x <= px <= x + w and y <= py <= y + h): return False
        cx = min(max(px, x + r), x + w - r)
        cy = min(max(py, y + r), y + h - r)
        return (px - cx) ** 2 + (py - cy) ** 2 <= r * r
    return inside

def circle(cx, cy, r):
    return lambda px, py: (px - cx) ** 2 + (py - cy) ** 2 <= r * r

def arc(cx, cy, r, t, a0, a1):
    def inside(px, py):
        d = math.hypot(px - cx, py - cy)
        if abs(d - r) > t / 2: return False
        a = math.degrees(math.atan2(py - cy, px - cx)) % 360
        return a0 <= a <= a1
    return inside

def line(x0, y0, x1, y1, t):
    def inside(px, py):
        dx, dy = x1 - x0, y1 - y0
        k = max(0, min(1, ((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy)))
        return math.hypot(px - (x0 + k * dx), py - (y0 + k * dy)) <= t / 2
    return inside

def hexcol(h): return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))

# Shapes in 180px space, painted in order (later wins).
def metal(py): # vertical gradient
    t = (py - 40) / 110
    a, b = hexcol('#f6f7fd'), hexcol('#a9b1cb')
    return tuple(int(a[i] + (b[i] - a[i]) * max(0, min(1, t))) for i in range(3))

layers = [
    (lambda px, py: True, hexcol('#1a1528')),
    (circle(90, 96, 80), hexcol('#2a2147')),
    (line(90, 44, 90, 24, 6), hexcol('#7a83a4')),
    (circle(90, 20, 10), hexcol('#6ff3ff')),
    (rrect(14, 76, 18, 34, 6), hexcol('#8790b0')),
    (rrect(148, 76, 18, 34, 6), hexcol('#8790b0')),
    (rrect(24, 40, 132, 110, 34), 'metal'),
    (rrect(38, 56, 104, 76, 20), hexcol('#10172a')),
    (rrect(58, 72, 16, 24, 8), hexcol('#6ff3ff')),
    (rrect(106, 72, 16, 24, 8), hexcol('#6ff3ff')),
    (arc(90, 98, 16, 5, 30, 150), hexcol('#6ff3ff')),
]

def color_at(px, py):
    c = None
    for test, col in layers:
        if test(px, py):
            c = metal(py) if col == 'metal' else col
    return c

rows = []
for y in range(N):
    row = bytearray([0])
    for x in range(N):
        acc = [0, 0, 0]
        for sy in range(SS):
            for sx in range(SS):
                c = color_at(x + (sx + .5) / SS, y + (sy + .5) / SS)
                for i in range(3): acc[i] += c[i]
        row += bytes(v // (SS * SS) for v in acc)
    rows.append(bytes(row))

def chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)

png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', N, N, 8, 2, 0, 0, 0)) \
    + chunk(b'IDAT', zlib.compress(b''.join(rows), 9)) + chunk(b'IEND', b'')
out = os.path.join(os.path.dirname(__file__), '..', 'public', 'apple-touch-icon.png')
open(out, 'wb').write(png)
print('wrote', os.path.normpath(out), len(png), 'bytes')
