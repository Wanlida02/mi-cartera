"""Prueba del vigilante del PC con un Drive en memoria y scripts de descarga simulados."""
import sys, tempfile, urllib.error
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "herramientas"))
import vigilante as V

class Dr:
    def __init__(self, enc): self.f = {V.F_ENC: {"encargos": enc}}; self.vistos = []; self.roto = False
    def leer(self, n): return self.f.get(n)
    def escribir(self, n, o):
        if self.roto: raise urllib.error.URLError("sin red")
        self.vistos += [(k, v["estado"]) for k, v in o["encargos"].items()]; self.f[n] = o

with tempfile.TemporaryDirectory() as t:
    base, orden = Path(t), []
    V.identificar = lambda s: {"FNX.L": {"titulo": "Fonix Plc"}, "KEYS": {"titulo": "Keysight Technologies"}, "ROY": {"titulo": "Royal Bank"}}[s]
    def ejecutar(args, m):
        orden.append([str(a) for a in args])
        if "informes_anuales" in str(args[0]):
            if args[1] == "ROY": return 1, "Hay varias empresas que encajan\n1. A\n2. B"
            c = base / (args[3] + V.SUFIJO); c.mkdir(exist_ok=True); (c / "x_AR_2025.pdf").write_text("x"); (c / "x_datos.csv").write_text("x")
        return 0, ""
    V.ejecutar = ejecutar
    (base / "Royal annual report").mkdir()
    enc = [dict(id="a", tk="FNX", simbolo="FNX.L", nombre="Fonix"), dict(id="b", tk="KEYS", simbolo="KEYS", nombre="Keystone Law"),
           dict(id="c", tk="X", simbolo="--carpeta", nombre="X"), dict(id="d", tk="ROY", simbolo="ROY", nombre="Royal")]
    dr, est = Dr(enc), {"encargos": {}}
    assert V.vuelta(dr, est, base) == 4
    e = est["encargos"]
    assert e["a"]["estado"] == "lista" and e["a"]["carpeta"] == "Fonix Plc annual report" and e["a"]["cifras"], e
    assert ("a", "descargando") in dr.vistos and "completar_cifras" in orden[1][0] and "--drive" in orden[2]
    assert e["b"]["estado"] == "confirmar" and "Keysight" in e["b"]["msg"], e
    assert e["c"]["estado"] == "error" and "no es válido" in e["c"]["msg"], e
    assert e["d"]["estado"] == "error" and "1. A" in e["d"]["msg"], e
    assert V.vuelta(dr, est, base) == 0, "lo terminado no se repite"
    # confirmado: sigue adelante; cancelado: desaparece del estado
    dr.f[V.F_ENC]["encargos"] = [dict(enc[1], id="b2", confirmado=True)]
    V.vuelta(dr, est, base); assert list(est["encargos"]) == ["b2"] and est["encargos"]["b2"]["estado"] == "lista", est
    # carpetas: la que ya existe se reutiliza; nunca se mezcla con otra empresa ni se sale de la base
    assert V.nombre_carpeta(base, dict(tk="ROY", simbolo="ROY", carpeta="Royal annual report"), "Royal Bank") == "Royal"
    (base / "Royal Gold Inc annual report").mkdir()
    assert V.nombre_carpeta(base, dict(tk="RGLD", simbolo="RGLD"), "Royal Gold, Inc.") == "Royal Gold Inc RGLD"
    assert V.nombre_carpeta(base, dict(tk="A", simbolo="A.L", carpeta="..\\otra annual report"), "Alfa/Beta: x") == "Alfa Beta x"
    # sin red a mitad: no se da por terminado, se reintenta
    dr.f[V.F_ENC]["encargos"] = [dict(enc[0], id="r")]; dr.roto = True
    try: V.vuelta(dr, est, base); raise AssertionError("debía propagar el fallo de red")
    except urllib.error.URLError: pass
    dr.roto = False; assert V.vuelta(dr, est, base) == 1 and est["encargos"]["r"]["estado"] == "lista"
    # un encargo antiguo que quedó sin cifras se repite solo una vez con el lector nuevo
    est["encargos"]["r"] = {"estado": "lista", "cifras": False}; orden.clear()
    assert V.vuelta(dr, est, base) == 1 and est["encargos"]["r"]["cifras"] and any("completar_cifras" in o[0] for o in orden) and V.vuelta(dr, est, base) == 0
    est["encargos"]["r"]["cifras"] = False; assert V.vuelta(dr, est, base) == 0
    # al repetir un encargo no se pierden los enlaces a los informes
    c = base / "Royal annual report"; f = c / "Royal_fuentes.md"; cab = "# R\n\nticker ROY\n\n| Año | Tipo | Fecha | Doc |\n|---|---|---|---|\n"
    f.write_text(cab + "| 2024 | AR | — | ya estaba |\n| 2025 | AR | x | [n](https://n) |\n\nNota: z\n", encoding="utf-8")
    V.conservar_fuentes(c, cab + "| 2024 | AR | x | [a](https://a) |\n| 2025 | AR | x | [v](https://v) |\n| 2026 | AR | x | [w](https://w) |\n")
    assert f.read_text(encoding="utf-8") == cab + "| 2024 | AR | x | [a](https://a) |\n| 2025 | AR | x | [n](https://n) |\n| 2026 | AR | x | [w](https://w) |\n\nNota: z\n", f.read_text(encoding="utf-8")
    # al terminar un encargo se repasan todas las empresas; si algo cambia, se vuelve a subir el índice
    orden.clear(); V.ejecutar = lambda a, m: (orden.append([str(x) for x in a]), (0, "Repaso: 2 empresas completadas A, B"))[1]
    # ideas del agente: se suben a Drive solo cuando cambia el archivo, y nunca uno estropeado
    f = base / "ideas.json"; d2 = type("D", (), {"n": [], "escribir": lambda self, n, o: self.n.append((n, o))})()
    assert V.subir_ideas(d2, None, f) is None and not d2.n
    f.write_text('{"ideas": [{"tk": "A"}]}', encoding="utf-8"); m = V.subir_ideas(d2, None, f)
    assert m and d2.n == [("mi-cartera-ideas.json", {"ideas": [{"tk": "A"}]})] and V.subir_ideas(d2, m, f) == m and len(d2.n) == 1
    f.write_text('{"ideas": ', encoding="utf-8"); V.subir_ideas(d2, 1, f); assert len(d2.n) == 1
    V.repaso(base); assert "--todas" in orden[0] and "--drive" in orden[1]
    orden.clear(); V.ejecutar = lambda a, m: (orden.append(a), (0, "Repaso: 0 empresas completadas "))[1]; V.repaso(base); assert len(orden) == 1
print("vigilante ok")
