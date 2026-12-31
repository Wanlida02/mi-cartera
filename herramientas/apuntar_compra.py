#!/usr/bin/env python3
"""
apuntar_compra.py — Apunta en tu Google Drive una compra ya hecha y confirmada, igual que el botón «Comprar» de la app.

  python apuntar_compra.py --tk ABC --empresa "Empresa" --broker XTB --cantidad 10 --precio 12.5 --moneda USD --fecha 2026-12-31 --sector Salud

Guarda antes una copia de los datos en ~/.mi-cartera. No escribe nada si la compra ya está apuntada o si los datos
cambian mientras tanto. La app la recibe al sincronizar. No envía órdenes a ningún broker.
"""
from __future__ import annotations

import argparse, copy, json, random, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
F = "mi-cartera-datos.json"


def apuntar(d: dict, x: dict) -> str:
    """Añade la compra a «d» con las mismas reglas que Logic.compra (mismo ticker y broker: suma y rehace el precio medio)."""
    if not (x["cantidad"] > 0 and x["precio"] > 0):
        raise ValueError("cantidad o precio no válidos")
    for m in d["movimientos"]:
        if m.get("tipo") == "compra" and m.get("fecha") == x["fecha"] and m.get("broker") == x["broker"] and m.get("cantidad") == x["cantidad"] and m.get("precio") == x["precio"]:
            raise ValueError("esa compra ya está apuntada")
    ex = [p for p in d["posiciones"] if (p.get("ticker") or "").upper() == x["tk"] and (p.get("broker") or "") == x["broker"]]
    antes = copy.deepcopy(ex[0]) if ex else None
    if ex:
        p = ex[0]
        if p["moneda"] != x["moneda"]:
            raise ValueError("esa posición está en " + p["moneda"])
        n = round(p["cantidad"] + x["cantidad"], 8)
        if p.get("precio_medio_compra") is not None:
            p["precio_medio_compra"] = (p["cantidad"] * p["precio_medio_compra"] + x["cantidad"] * x["precio"]) / n
        else:
            p["precio_medio_compra"] = x["precio"]
        p["cantidad"] = n
    else:
        p = {"empresa": x["empresa"], "ticker": x["tk"], "broker": x["broker"], "cantidad": x["cantidad"], "precio_medio_compra": x["precio"],
             "moneda": x["moneda"], "sector": x["sector"], "fecha_compra": x["fecha"], "notas": ""}
        d["posiciones"].append(p)
    ms = int(time.time() * 1000)
    d["movimientos"].append({"tipo": "compra", "empresa": p["empresa"], "broker": x["broker"], "cantidad": x["cantidad"], "precio": x["precio"],
                             "moneda": x["moneda"], "fecha": x["fecha"], "antes": antes, "id": f"m_{ms}_{random.randrange(1000)}"})
    d["updatedAt"] = ms
    return f"{p['empresa']}: {p['cantidad']} acciones a {p['precio_medio_compra']:.4f} {p['moneda']} de media"


def main():
    import vigilante as V
    ap = argparse.ArgumentParser(description="Apunta en Drive una compra ya hecha.")
    for k in ("tk", "empresa", "broker", "moneda", "fecha"):
        ap.add_argument("--" + k, required=True)
    ap.add_argument("--sector", default="")
    ap.add_argument("--cantidad", type=float, required=True)
    ap.add_argument("--precio", type=float, required=True)
    x = vars(ap.parse_args())
    x["tk"] = x["tk"].upper()
    if x["cantidad"].is_integer():
        x["cantidad"] = int(x["cantidad"])
    dr = V.Drive()
    d = dr.leer(F)
    if not d or not d.get("posiciones"):
        sys.exit("No encuentro tus datos en Drive")
    visto = d.get("updatedAt")
    copia = V.SD.DIR / f"datos_antes_de_{x['tk']}_{int(time.time())}.json"
    copia.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
    try:
        msg = apuntar(d, x)
    except ValueError as e:
        sys.exit(f"No se ha apuntado: {e}")
    if dr.leer(F).get("updatedAt") != visto:
        sys.exit("No se ha apuntado: los datos acaban de cambiar en Drive. Vuelve a intentarlo.")
    dr.escribir(F, d)
    r = dr.leer(F)
    if r != d:
        sys.exit(f"Lo escrito no coincide con lo leído. Copia anterior: {copia}")
    print("Apuntado.", msg, "| posiciones:", len(r["posiciones"]), "| copia:", copia.name)


if __name__ == "__main__":
    main()
