"""apuntar_compra.py: posición nueva, ampliación con precio medio y sin duplicados."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "herramientas"))
import apuntar_compra as A
d = {"posiciones": [], "movimientos": [], "updatedAt": 1}
x = dict(tk="ABC", empresa="Abc", broker="XTB", cantidad=10, precio=2.0, moneda="USD", fecha="2026-01-02", sector="Salud")
A.apuntar(d, x); assert d["posiciones"][0]["cantidad"] == 10 and d["movimientos"][0]["antes"] is None and d["updatedAt"] > 1
A.apuntar(d, dict(x, precio=4.0, fecha="2026-01-03")); p = d["posiciones"][0]
assert len(d["posiciones"]) == 1 and p["cantidad"] == 20 and p["precio_medio_compra"] == 3 and d["movimientos"][1]["antes"]["cantidad"] == 10
for malo in (x, dict(x, cantidad=0), dict(x, moneda="EUR", fecha="2026-01-04")):
    try: A.apuntar(d, malo); raise SystemExit("debía rechazarse: " + str(malo))
    except ValueError: pass
assert len(d["movimientos"]) == 2 and d["posiciones"][0]["cantidad"] == 20
A.apuntar(d, dict(x, broker="IBKR", fecha="2026-01-05")); assert len(d["posiciones"]) == 2
print("apuntar_compra ok")
