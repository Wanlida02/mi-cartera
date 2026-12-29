#!/usr/bin/env python3
"""
completar_cifras.py — Saca de los PDF de una empresa las cifras que ninguna fuente automática da (SEC o registro europeo), sin pedir nada.

  · Si no hay <Empresa>_datos.csv, lo crea. Si lo hay pero con huecos, rellena SOLO los huecos: una cifra oficial nunca se cambia.
  · Si falta el último informe, lo busca en la web de la propia empresa (la dirección sale de sus PDF).

Cómo se contrasta cada cifra (las que no pasan ningún control llevan asterisco y su explicación)
  1) Cada estado tiene que cuadrar entero (BAI − impuestos = beneficio, activo = pasivo + patrimonio, flujos = variación de caja).
     Si no cuadra, no se usa ninguna de sus cifras: es la señal de que se ha leído la página, la columna o la unidad equivocada.
  2) Cada informe trae su ejercicio y el anterior: la cifra debe repetirse en el informe del año contiguo.
  Si dos informes discrepan se usa el valor más conservador, con asterisco.

Uso:  python completar_cifras.py "Fonix Mobile" [--simular] [--sin-web] [--comparar]
      --comparar  no escribe: enseña en qué se diferencia lo leído de los PDF del CSV oficial (para medir la fiabilidad)
Requisitos: pip install pypdf
"""
from __future__ import annotations

import argparse, csv, datetime as dt, hashlib, html, json, os, re, shutil, sys, tempfile, unicodedata, urllib.error, urllib.parse, urllib.request, urllib.robotparser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from csv_desde_pdf import CARPETA_BASE, SUFIJO, a_numero, leer_csv, num_csv

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
MESES = "january february march april may june july august september october november december".split()
V, EB, GF, NI, BAI, TAX, BPA, ACC = "Ventas", "Beneficio operativo (EBIT)", "Gastos financieros (brutos)", "Beneficio neto", "Beneficio antes de impuestos", "Impuesto sobre beneficios", "BPA diluido", "Acciones diluidas (media) (millones)"
DA, FCO, CX, SBC, DIV, REC = "Amortizaciones (D&A)", "Flujo de caja operativo", "Capex", "Remuneración en acciones (SBC)", "Dividendos pagados", "Recompras"
CAJA, DCP, DLP, ARR, FC, AT, PN = "Caja y equivalentes", "Deuda corto plazo", "Deuda largo plazo", "Arrendamientos (pasivo)", "Fondo de comercio", "Activo total", "Patrimonio neto (dominante)"
FCF, DT, DN, EBITDA = "FCF (FCO − Capex)", "Deuda financiera total", "Deuda neta (sin arrendamientos)", "EBITDA (EBIT + D&A)"
ORDEN = [V, EB, GF, NI, BAI, TAX, BPA, ACC, DA, FCO, CX, SBC, DIV, REC, CAJA, DCP, DLP, ARR, FC, AT, PN, FCF, DT, DN, EBITDA, "Margen operativo %", "Margen neto %", "Margen FCF %", "ROE %", "Deuda neta / EBITDA", "FCF / acción"]
NUCLEO = (V, EB, NI, BPA)
PRUDENTE_ALTO = {GF, TAX, CX, DCP, DLP, ARR, ACC, SBC, DA}          # en estas, lo conservador es la cifra mayor

# ---------------------------------------------------------------- texto → filas
norm = lambda s: re.sub(r"[’‘ʹˊ`´]", "'", re.sub(r"[‐‑‒–—−]", "-", unicodedata.normalize("NFKC", s or "")))
NUM = r"\(?-?\s?[£€$]?\(?\d{1,3}(?:[ .,]\d{3})+(?:[.,]\d+)?\)?|\(?-?[£€$]?\(?\d+(?:[.,]\d+)?\)?"
CELDA = re.compile(rf"(?:{NUM})\s?(?:p|c|pence|cents)?|-|nil", re.I)
PCT = re.compile(r"[(-]?-?\d+(?:[.,]\d+)?\s?%\)?|[£€$]|\(\*\)")                # columnas de porcentajes y símbolos sueltos: no cuentan


def valor(tok: str, bpa=False):
    t = tok.strip().lower()
    if t in ("-", "nil"):
        return 0.0
    pen = bool(re.search(r"(p|c|pence|cents)$", t))
    v = a_numero(re.sub(r"[£€$a-z\s]", "", t), bpa)
    return None if v is None else (v / 100 if pen and bpa else v)


def cortar(linea: str):
    """(etiqueta, [celdas numéricas del final]) de una línea en modo columnas."""
    ln = re.sub(r"(?<=[A-Za-z)] )(\d{1,2}[a-z]?)(\()", r"\1  \2", linea.rstrip())   # «Taxation 8(3,245)»: la nota va pegada al importe
    ln = re.sub(r"(\s\d{1,2})(\(\d)", r"\1  \2", ln)
    ln = re.sub(r"(?<=[a-z])(\(?\d{1,3},\d{3})", r"  \1", ln)            # «end of period17,336»
    ln = re.sub(r"(\(\d{1,3}), (\d{3}\))", r"\1,\2", ln)            # «(7, 260)»: espacio suelto dentro del número
    partes, cel = re.split(r"\s{2,}", ln.strip()), []
    while len(partes) > 1 and (CELDA.fullmatch(partes[-1].strip()) or PCT.fullmatch(partes[-1].strip())):
        x = partes.pop().strip()
        if not PCT.fullmatch(x):
            cel.insert(0, x)
    toks = " ".join(partes).split(" ")                          # importes separados por un solo espacio
    while len(toks) > 1 and (CELDA.fullmatch(toks[-1]) or PCT.fullmatch(toks[-1])) and not (cel and re.fullmatch(r"-|\d{4}", toks[-1])):
        x = toks.pop()
        if not PCT.fullmatch(x):
            cel.insert(0, x)
    sinnota = lambda z: re.sub(r"(?:\s+notes?)?(?:[\s,/&]+\d{1,2}(?:\.\d{1,2})?)+$", "", re.sub(r"^[-•*]\s*", "", z)).strip()
    return sinnota(" ".join(toks)), cel, sinnota(partes[-1]) if len(partes) > 1 else ""


def en_dos(texto: str) -> str:
    """Página con dos cuadros en paralelo (activo | pasivo): se corta por el hueco del medio y se pone uno debajo del otro."""
    ls = [norm(x) for x in texto.splitlines()]
    mejor = None
    for x in ls:
        ys = list(re.finditer(r"(?<!\d)20\d\d(?!\d)", x))
        if len(ys) == 4 and [y.group() for y in ys[:2]] == [y.group() for y in ys[2:]] and ys[0].group() != ys[1].group():
            resto = len(re.sub(r"\s|20\d\d", "", x))
            if mejor is None or resto < mejor[0]:
                mejor = (resto, ys[1].end(), ys[2].start())
    if not mejor:
        return texto
    _, a, b = mejor
    cruce = {x: sum(len(l) > x and l[x] != " " for l in ls) + sum(len(l) > x - 1 and l[x - 1] != " " for l in ls) for x in range(a, b + 1)}
    corte = min(cruce, key=lambda x: (cruce[x], x))
    return "\n".join([l[:corte] for l in ls] + [l[corte:] for l in ls])


class Tabla:
    """Un estado financiero: filas (sección, etiqueta, valor del año, valor del anterior)."""

    def __init__(self, texto: str, anio: int):
        self.txt, self.filas, self.divisa, self.escala = texto, [], None, None
        ls = [norm(x) for x in en_dos(texto).splitlines()]
        brutas = [cortar(x) for x in ls if x.strip()]
        cuenta = {}
        for _, c, _ in brutas:
            if len(c) >= 2 and any(len(re.sub(r"\D", "", x)) > 2 for x in c):
                cuenta[len(c)] = cuenta.get(len(c), 0) + 1
        orden = [re.findall(r"(?<!\d)20\d\d(?!\d)", x) for x in ls]
        cabs = [(len(re.sub(r"\s|20\d\d", "", x)), i, o) for i, (x, o) in enumerate(zip(ls, orden)) if len(o) >= 2 and str(anio) in o and str(anio - 1) in o]
        ys = min(cabs)[2] if cabs else None
        self.ok = ys is not None
        if not ys:
            return
        inv = ys.index(str(anio)) > ys.index(str(anio - 1))
        # 2 columnas (año, anterior), 3 (año, anterior, anteanterior) o 2×k (ajustado, excepcional, TOTAL por año)
        distintos = list(dict.fromkeys(ys))
        n = max(cuenta, key=lambda k: (cuenta[k], -k)) if cuenta else 2
        if n - 1 in cuenta and cuenta[n - 1] >= 0.35 * cuenta[n] and (n - 1) % len(distintos) == 0:
            n -= 1                                              # la moda llevaba la columna de notas
        if n % len(distintos):
            n = n - 1 if n > 2 and (n - 1) % len(distintos) == 0 else len(distintos)
        k = max(1, n // len(distintos))
        ia, ip = distintos.index(str(anio)), distintos.index(str(anio - 1))
        ca, cp = ia * k + k - 1, ip * k + k - 1
        sec, previa = "", ""
        for etq, c, corta in brutas:
            if len(c) == n + 1 and re.fullmatch(r"\d{1,2}(?:\.\d{1,2})?", c[0]):
                c = c[1:]
            if len(c) != n:
                if not c or len(c) == 1 and re.fullmatch(r"\d{1,2}", c[0]):
                    m = re.search(r"(operating|invest|financ)(?:ing|ment)? activities", etq, re.I)
                    sec = {"o": "operating", "i": "investing", "f": "financing"}[m.group(1)[0].lower()] if m and not re.match(r"net", etq, re.I) else sec
                    b = re.match(r"(non-current|current|total)? ?(assets|liabilities|equity)\b", etq, re.I)
                    sec = b.group(0).lower() if b else sec
                    if re.match(r"weighted.average|number of (ordinary )?shares|shares (outstanding|used)|average (number of )?shares", etq, re.I):
                        sec = "acciones"
                previa = etq if not c else ""
                continue
            larga = (previa + " " + etq).strip() if previa and (etq[:1].islower() or previa.endswith((",", "/", "and", "of", "to"))) else etq
            self.filas.append((sec, etq, larga, valor(c[ca]), valor(c[cp]), valor(c[ca], True), valor(c[cp], True), c[ca], corta or etq))
            previa = ""

    def buscar(self, patron, sec=None, no=None):
        rx, rn = re.compile(patron, re.I), re.compile(no, re.I) if no else None
        return [f for f in self.filas if (rx.match(f[1]) or rx.match(f[2]) or rx.match(f[8])) and not (rn and rn.search(f[2] if rx.match(f[1]) or rx.match(f[2]) else f[8])) and (sec is None or f[0] in sec) and f[3] is not None and f[4] is not None]


MON = {"£": "GBP", "€": "EUR", "$": "USD", "us$": "USD", "a$": "AUD", "c$": "CAD", "euro": "EUR", "euros": "EUR", "pounds": "GBP", "sterling": "GBP", "dollars": "USD", "us dollars": "USD", "u.s. dollars": "USD"}
M_ = r"US\$|A\$|C\$|[£€$]|U\.?S\.? dollars|(?<![a-z])(?:GBP|EUR|USD|CHF|SEK|NOK|DKK|PLN|AUD|CAD)|(?<![a-z])euros?|(?<![a-z])(?:pounds|dollars)"
E_ = r"'?000s?(?!\d)|k(?![a-z])|mn?(?![a-z])|millions?|thousands?"


def unidad(txt: str):
    """(divisa, factor a millones) según lo que declara la página; la divisa puede ser None si solo dice «in millions»."""
    t = norm(txt)
    esc = lambda e: 1.0 if re.match(r"m", e, re.I) else 1e-3
    div = lambda d: MON.get(d.lower(), d.upper())
    for rx, d, e in ((rf"({M_})\s?(?:in )?({E_})", 1, 2), (rf"({E_})\s(?:of )?({M_})", 2, 1), (r"(?<![a-z])(m|k|t)(SEK|NOK|DKK|EUR|CHF|USD)", 2, 1)):
        m = re.search(rx, t, re.I)
        if m:
            return div(m.group(d)), 1e-3 if m.group(e).lower() == "t" else esc(m.group(e))
    m = re.search(r"\(?(?:amounts )?in (millions|thousands)", t, re.I)
    if m:
        return ("USD" if "$" in t else None), esc(m.group(1))
    m = re.search(r"\((?:amounts )?in (euros?|pounds|dollars|£|€)\)", t, re.I)
    return (div(m.group(1)), 1e-6) if m else (None, None)


# ---------------------------------------------------------------- PDF
CLAVES = {
    "res": [r"\b(revenue|turnover|net sales|sales)\b", r"operating (profit|income|result)|profit from operations|\bebit\b", r"taxation|income tax|tax (expense|charge)|\btax(es)?\b", r"(profit|loss|income|earnings).{0,40}(for the|before)|net (profit|income)"],
    "bal": [r"total assets", r"cash and (cash )?equivalent|cash at bank", r"(total|net).{0,30}(equity|liabilities)|net assets", r"payables?|borrowings|debt"],
    "flu": [r"operating activities", r"investing activities", r"financing activities", r"cash and cash equivalents?"],
}
TITULO = {"res": r"(statement|account)s? of (total )?(comprehensive )?(income|profit|operations|earnings)|income statement|profit (and|or|&) loss",
          "bal": r"statements? of financial position|balance sheet", "flu": r"statements? of cash ?flows?|cash ?flow statement"}


def paginas(ruta: Path):
    from pypdf import PdfReader
    rd, llano = PdfReader(str(ruta)), []
    for p in rd.pages:
        try:
            llano.append(norm(p.extract_text() or ""))
        except Exception:
            llano.append("")

    def columnas(i):
        try:
            return rd.pages[i].extract_text(extraction_mode="layout") or ""
        except Exception:
            return ""
    return llano, columnas


def estados(llano: list[str], columnas, anio: int) -> dict:
    """Página de cada estado: con su título, los dos años y que cuadre. Entre las que cuadran, la que además casa con los otros estados."""
    out, memo = {}, {}
    col = lambda i: memo.setdefault(i, columnas(i))
    for tipo in ("res", "flu", "bal"):
        cand, elegida = [], None
        for i, t in enumerate(llano):
            plano = re.sub(r"\s+", " ", t); cab = plano[:700]          # el título puede venir partido en dos líneas
            if not re.search(TITULO[tipo], plano, re.I):
                continue
            if re.search(r"separate financial|individual (annual )?(accounts|financial)|(parent )?company (only|statement|balance|income|cash)|five.year|ten.year|pro.?forma", cab, re.I) and not re.search(r"consolidated", cab, re.I):
                continue                                        # cuentas de la matriz sola o series históricas
            for u in (t, t + "\n" + (llano[i + 1] if i + 1 < len(llano) else "")):   # el estado puede ocupar dos páginas
                pts = sum(bool(re.search(r, u, re.I)) for r in CLAVES[tipo])
                if pts >= 3 and str(anio) in u and str(anio - 1) in u and len(re.findall(r"\d[\d,.]{2,}", u)) >= 16:
                    malo = bool(re.search(r"underlying (free )?cash|parent company", cab, re.I))
                    cand.append((-(pts + 3 * bool(re.search(TITULO[tipo], cab, re.I)) + 2 * bool(re.search(r"consolidated|group", cab, re.I)) - 4 * malo - (u is not t)), i))
                    break
        for _, i in sorted(cand)[:8]:
            for extra in ((), (i + 1,)):
                if extra and i + 1 >= len(llano):
                    continue
                tb = Tabla("\n".join([col(i)] + [col(j) for j in extra]), anio)
                if not tb.ok:
                    continue
                d = leer(tipo, tb)
                if not d.get("cierra") or tipo == "res" and V not in d or tipo == "bal" and AT not in d:
                    continue
                tb.pag, tb.d, tb.cruza = i + 1, d, tipo == "res"
                tb.divisa, tb.escala = unidad(tb.txt)
                e = lambda k: (out[k].escala or 0) if k in out else 0
                if tipo == "flu" and "res" in out:              # los flujos parten del mismo beneficio que la cuenta de resultados
                    r = out["res"].d
                    tb.cruza = any(f[3] and abs(f[3] * (tb.escala or e("res") or 1) - r[m][0] * (e("res") or tb.escala or 1)) <= 1.01 * (e("res") or tb.escala or 1) for m in (NI, BAI, "total") if m in r for f in tb.filas)
                if tipo == "bal" and "flu" in out and CAJA in d and out["flu"].d.get("fin"):
                    a, b = d[CAJA][0] * (tb.escala or e("flu") or 1), out["flu"].d["fin"][0] * (e("flu") or tb.escala or 1)
                    tb.cruza = abs(a - b) <= max(1.01 * (tb.escala or 1), 0.002 * abs(b))
                if elegida is None or tb.cruza and not elegida.cruza:
                    elegida = tb
                break
            if elegida and elegida.cruza:
                break
        if elegida:
            out[tipo] = elegida
    return out


# ---------------------------------------------------------------- filas → cifras   (cada cifra: (año, anterior, etiqueta))
# «amortizaciones» que no son del inmovilizado: comisiones de venta, costes de contratos, descuentos de deuda o de bonos
NO_DA = r"deferred|contract|commission|discount|premium|issuance|securities"


def leer(tipo: str, t: Tabla) -> dict:
    d = {}

    def una(met, patron, sec=None, no=None, absol=False, ultima=False):
        fs = t.buscar(patron, sec, no)
        if fs and met not in d:
            f = fs[-1 if ultima else 0]
            d[met] = (abs(f[3]), abs(f[4]), f[2]) if absol else (f[3], f[4], f[2])

    def suma(met, patron, sec=None, no=None, absol=True):
        fs = t.buscar(patron, sec, no)
        if fs:
            a, b = sum(f[3] for f in fs), sum(f[4] for f in fs)
            d[met] = (abs(a), abs(b), " + ".join(f[2][:60] for f in fs)) if absol else (a, b, " + ".join(f[2][:60] for f in fs))
    if tipo == "res":
        no = r"adjusted|underlying|before (exceptional|interest)|cost of|deferred|other"
        for rx in (r"total (group |net )*(revenues?|turnover|sales)$", r"(group |net )*(revenues?|turnover|sales)$", r"(total |group |net )*(revenues?|turnover|sales)( from .*| and other income)?$"):
            una(V, rx, no=r"cost of|adjusted|underlying")
        una(EB, r"(group |total |statutory )?(operating (profit|\(?loss\)?|income|result)|profit from operations|(profit|result|income)[ /()a-z]{0,10} from (operating activities|operations)|ebit\b)", no=no)
        una(GF, r"(finance|financial|interest) (costs?|expenses?|payable)|interest expense", absol=True)
        rb = r"(group )?(net )?(profit|\(?loss\)?|income|earnings|result)[ /()a-z]{0,12} ?(before|on ordinary activities before) (provision for )?(income )?tax|pre-?tax (profit|income|earnings)"
        rt = r"(total )?((benefit |provision |\(provision\) |\(benefit\) )*(from |for ))?(income |corporation |corporate )?(tax|taxes|taxation)( |$|\()|tax (expense|charge|on)"
        bs, ts = t.buscar(rb, no=r"adjusted|underlying|interest"), t.buscar(rt, no=r"before|after|r&d|deferred|effect|relating|current tax")
        rs = [f for f in t.filas if f[3] is not None and f[4] is not None and re.search(r"profit|loss|income|result|earnings|owners|holders|shareholders|parent|^$", f[2] + f[8], re.I)]
        ds = [f for f in t.buscar(r".*discontinued", no=r"per share|continuing and") if f[3] or f[4]][:1]
        ms = [f for f in t.filas if f[3] is not None and f[4] is not None and re.search(r"minorit|non-?\s?controlling|attributable to non-$", f[2], re.I)]
        ig = lambda f, x: abs(f[3] - x[0]) <= 1.01 and abs(f[4] - x[1]) <= 1.01
        for b, x, s in ((b, x, s) for b in bs for x in ts for s in (1, -1)):
            tot = [b[3] - s * x[3], b[4] - s * x[4]]
            fila = next((f for f in rs if f is not b and ig(f, tot)), None)
            for q in (t.buscar(r"(share of|equity.method|.*associates)") if not fila else ()):
                y = [tot[0] + q[3], tot[1] + q[4]]; fila = next((f for f in rs if f is not b and ig(f, y)), None)
                if fila:
                    tot = y; break
            if not fila or not (x[3] or x[4]):
                continue
            d[BAI], d[TAX] = (b[3], b[4], b[2]), (s * x[3], s * x[4], x[2])
            if ds:
                y = [tot[0] + ds[0][3], tot[1] + ds[0][4]]; g = next((f for f in rs if ig(f, y)), None)
                tot, fila = (y, g) if g else (tot, fila)
            d[NI], d["cierra"], d["total"] = (fila[3], fila[4], fila[2]), True, (fila[3], fila[4])
            for m in ms:                                        # parte de los minoritarios: el beneficio que vale es el de la matriz
                g = next((f for z in (1, -1) for f in rs if f is not m and (m[3] or m[4]) and ig(f, (tot[0] - z * m[3], tot[1] - z * m[4])) and not ig(f, tot)), None)
                if g:
                    d[NI], d["dom"] = (g[3], g[4], g[2]), True; break
            break
        for met, rx in ((BPA, r"(- ?)?(diluted|basic and diluted|(net )?(earnings|profit|loss|income).{0,40}(diluted))"), ("BPA básico", r"(- ?)?(basic|(net )?(earnings|profit|loss|income) per .{0,30}basic|earnings per (ordinary )?share( \(.{1,12}\))?$)")):
            fs = [f for f in t.buscar(rx, no=r"adjusted|underlying|headline|weighted|number") if f[5] is not None and 0 < abs(f[5]) < 5000 and f[0] != "acciones" and not re.fullmatch(r"20\d\d", f[7])]
            if fs:
                f = fs[0]
                pen = re.search(r"\(?(pence|cents)\)?|\(p\)|\(c\)", t.txt, re.I) and not re.search(r"p|c", f[7], re.I)
                d[met] = (f[5] / 100, f[6] / 100, f[2]) if pen else (f[5], f[6], f[2])
        suma(DA, r"(allocations? to |provisions? for )?(depreciation|amorti[sz]ation)", no=r"before|lease liabilit|" + NO_DA)
        una(SBC, r"(share|equity|stock)[- ]based (payment|compensation)", no=r"before", absol=True)
    elif tipo == "bal":
        una(AT, r"total assets$|assets, total$")
        una(CAJA, r"cash( and (short.term deposits|cash equivalents?|bank balances?)| at bank)?")
        una(FC, r"goodwill")
        suma(ARR, r"(obligations under )?(current |non-current |long.term |short.term |operating |finance )*(lease|finance lease)s?( liabilit| oblig|$)|obligations under .*lease|lease liabilities")
        rd = r"((current|non-current|short.term|long.term|interest.bearing|bank|other|secured|unsecured) )*(borrowings?|loans?|bank (loans?|overdrafts?)|overdrafts?|debt|due to banks|financial liabilities|commercial paper|term debt|bonds?|loan notes|notes payable)( and .*)?"
        nl = r"receivable|to (associates|joint)|lease"
        cor = ("current liabilities",)
        act = {"assets", "non-current assets", "current assets", "total assets"}
        deu = [f for f in t.buscar(rd, {f[0] for f in t.filas} - act, nl) if (f[3] or f[4])]
        corto = lambda f: bool(re.search(r"(?<!non-)(?<!non )\bcurrent (?!maturities|portion)|\bshort.term", f[2], re.I)) or f[0] in cor and not re.search(r"non-?current|long.term", f[2], re.I)
        if any(re.search(r"other .*financial liabilities", f[2], re.I) for f in deu):
            d["amplia"] = True
        for met, si in ((DCP, True), (DLP, False)):
            fs = [f for f in deu if corto(f) == si]
            if fs:
                d[met] = (abs(sum(f[3] for f in fs)), abs(sum(f[4] for f in fs)), " + ".join(f[2][:60] for f in fs))
        una("pas", r"(total )?liabilities$")
        una("dom", r"(total )?(equity|shareholders' (equity|funds)|capital and reserves) attributable to|(total )?shareholders' (equity|funds)|equity attributable")
        una("nci", r"(non-?controlling|minority) interests?")
        una("pn", r"(total equity|net assets|total (shareholders'|stockholders') equity|equity)( \(deficit\))?$")
        una("pyp", r"total (equity and liabilities|liabilities and (total )?(shareholders' |stockholders' )?equity|equity & liabilities)")
        at, ps, pt, dm = d.get(AT), d.get("pas"), d.get("pn"), d.get("dom")
        if at and ps and not pt:
            pt = (at[0] - ps[0], at[1] - ps[1], "activo total − pasivo total")
            if any(f[3] is not None and abs(f[3] - pt[0]) <= 1.01 for f in t.filas) or re.search(re.escape(f"{pt[0]:,.0f}"), norm(t.txt)):
                d["pn"] = pt; d["cierra"] = True
        elif at and (ps and all(cuadra(ps[i] + pt[i], at[i], 0) for i in (0, 1)) or d.get("pyp") and all(cuadra(d["pyp"][i], at[i], 0) for i in (0, 1))):
            d["cierra"] = True
    else:
        op, fi, inv = ("operating",), ("financing",), ("investing",)
        una(FCO, r"(net )?cash.{0,45}operating activities|net cash.{0,30}operations|cash provided by operations", no=r"before|underlying|adjust", ultima=True)
        una("cfi", r"(net )?cash.{0,45}invest(ing|ment) activities", ultima=True)
        una("cff", r"(net )?cash.{0,40}financing activities", ultima=True)
        una("cfi", r"total$", inv, ultima=True); una("cff", r"total$", fi, ultima=True)
        una("ini", r"cash.{0,55}(beginning|start) of|cash and cash equivalents.{0,25}(opening|1 )|opening cash|cash.*brought forward")
        una("fin", r"cash.{0,55}end of|cash and cash equivalents.{0,25}(closing|31 |30 )|closing cash|cash.*carried forward")
        suma("fx", r"(effects?|impact|net|exchange|foreign|currency|translation).{0,40}(exchange|currency|difference)", sec=None, absol=False, no=r"net cash.*activities")
        suma(DA, r"(allocations? to |provisions? for )?(depreciation|amorti[sz]ation)", op, no=r"lease liabilit|debt|financing|" + NO_DA)
        una(SBC, r"(share|equity|stock)[- ]based (payment|compensation)|share option", op, absol=True)
        suma(CX, r"(net )?(increases? in (in)?tangible|increases? in (property|fixed)|(payments?|cash paid) (to acquire|for|on)|purchases? of|acquisitions? of|additions? to|investments? in|expenditure on|capital expenditure|capitali[sz]ed|capitali[sz]ation|development (costs|expenditure)|software)", inv,
             r"proceeds|disposal|\bleases?\b|real estate|equity|subsidiar|business|associate|joint|financial assets|securities|deposits|shares|net of cash|contingent|investment propert")
        suma(DIV, r"(equity |interim |final |ordinary )*dividends? (paid|to )|payments? of dividends?|dividends?$", fi, r"non-controlling|minority|received")
        una("neto", r"(net )?\(?(increase|decrease|change)[ /()a-z]{0,24} in cash")
        x = [d.get(k) for k in (FCO, "cfi", "cff")]
        if all(x):
            for i in (0, 1):
                tot, fx = sum(z[i] for z in x), (d.get("fx") or (0, 0))[i]
                obj = ([d["neto"][i]] if d.get("neto") else []) + ([d["fin"][i] - d["ini"][i]] if d.get("fin") and d.get("ini") else [])
                if not any(cuadra(tot + e, o, 0) for o in obj for e in (0, fx)):
                    break
            else:
                d["cierra"] = True
        suma(REC, r"(purchase|repurchase|buy.?back|acquisition)s? of (own|treasury|ordinary|company)? ?(shares|share capital)|share (buy.?back|repurchase)|own shares (purchased|acquired)", fi)
    return d


def cuadra(a, b, tol=0.005):
    return a is not None and b is not None and abs(a - b) <= max(1.51, tol * abs(b))


def informe(ruta: Path, anio: int, log=print) -> dict | None:
    """{'divisa', 'v': {métrica: (año, anterior, etiqueta, pág.)}, 'suma': {métricas que cuadran con las demás cuentas}, …}; importes en millones."""
    llano, col = paginas(ruta)
    if sum(map(len, llano)) < 5000:
        log(f"  {ruta.name}: es una imagen sin texto; no se puede leer"); return None
    es = estados(llano, col, anio)
    if "res" not in es:
        log(f"  {ruta.name}: no encuentro una cuenta de resultados que cuadre"); return None
    todo = "\n".join(llano)
    U, D0, R0 = {}, unidad(todo), es["res"].d
    for k, t in es.items():                                     # cada estado, con su propia unidad
        U[k] = t.escala
    divs = [t.divisa for t in es.values() if t.divisa] or [D0[0]]
    div, esc = divs[0], U.get("res") or next((e for e in U.values() if e), None) or D0[1]
    if not div:
        log(f"  {ruta.name}: no declara en qué divisa van las cifras"); return None
    ni, bp, accs = R0[NI][0], (R0.get(BPA) or R0.get("BPA básico") or (0,))[0], set()
    for m in re.finditer(r"(?<![\d.,])\d{1,3}(?:[,.]\d{3})+(?:\.\d)?(?![\d,])|(?<![\d.,])\d{1,4}\.\d(?!\d)", todo):
        ctx = todo[max(0, m.start() - 400):m.end() + 200]
        entero = len(re.sub(r"\D", "", m.group())) >= 7        # 99.732.071; si va en miles o millones, tiene que decir que es un número de acciones
        if re.search(r"share|stock", ctx, re.I) and (entero or re.search(r"weighted|number of", ctx, re.I) and not re.match(r"\s?[pc%]", todo[m.end():m.end() + 2])):
            accs.add((m.group(), bool(re.search(r"weighted|number of|average", ctx, re.I))))
    dec = max(2, len((re.search(r"\.(\d+)", f"{bp:.6f}".rstrip("0")) or [0, ""])[1])) if bp else 2

    declarada = es["res"].escala is not None                    # acciones en miles («15,004,697»): solo si la cuenta dice su unidad; si no, sería ambiguo

    def casa(e):                                                # beneficio / nº de acciones = BPA
        for z, media in accs:
            x = a_numero(z)
            for f in (1e-6, 1e-3, 1.0):
                if x and (f != 1e-6 or x >= 1e6) and (f != 1e-3 or x < 1e6 or media and declarada) and (f == 1.0) == ("." in z and x < 1e4) and x * f > 0.5 and abs(ni * e / (x * f) - bp) <= 0.51 * 10 ** -dec and abs(bp) >= 2 * 10 ** -dec:
                    return True
        return False
    acc_ok = bool(bp) and (casa(esc) if esc else False)
    if es["res"].escala is None and not acc_ok:                 # la cuenta no dice la unidad: solo vale la que casa con las acciones
        esc = next((e for e in (1e-6, 1e-3, 1.0) if bp and casa(e)), None); acc_ok = bool(esc)
        if not esc:
            log(f"  {ruta.name}: no declara en qué unidad van las cifras"); return None
        U = {k: es[k].escala or esc for k in es}
    U = {k: U.get(k) or esc for k in ("res", "bal", "flu")}; U["res"] = esc
    R, B, F = (dict(es[k].d) if k in es else {} for k in ("res", "bal", "flu"))
    ve = abs((R.get(V) or R[BAI])[0]) * U["res"]                # una unidad mal leída se nota en la magnitud
    if B and not 0.03 <= abs(B[AT][0]) * U["bal"] / (ve or 1) <= 60:
        log(f"  {ruta.name}: el balance no casa en magnitud con las ventas; no lo uso"); B = {}; es.pop("bal")
    if F and abs(F[FCO][0]) * U["flu"] / (ve or 1) > 8 or F and F[FCO][0] and abs(F[FCO][0]) * U["flu"] / (ve or 1) < 1e-4:
        log(f"  {ruta.name}: los flujos no casan en magnitud con las ventas; no los uso"); F = {}; es.pop("flu")
    for k in ("bal", "flu"):
        if k not in es:
            log(f"  {ruta.name}: no hay {'balance' if k == 'bal' else 'estado de flujos'} que cuadre; quedan vacías sus cifras")
    pag = {k: t.pag for k, t in es.items()}
    v, buenas, dudas = {}, set(), {}
    if B.get("amplia"):
        dudas = {m: "incluye otros pasivos financieros" for m in (DCP, DLP)}

    def pon(met, x, de):
        if x is not None and met not in v:
            e = 1 if met == BPA else U[de]
            v[met] = (x[0] * e, x[1] * e, x[2], pag.get(de))
    buenas |= {BAI, TAX} | ({NI} if R.get("dom") or not (B.get("nci") and B["nci"][0]) else set())
    if R.get(V) and R.get(EB) and R[V][0] < R[EB][0]:
        R.pop(EB)
    for m in (V, EB, GF, BAI, TAX, NI):
        pon(m, R.get(m), "res")
    pon(BPA, R.get(BPA) or R.get("BPA básico"), "res")
    if acc_ok:
        buenas.add(BPA)
    if F:
        buenas.add(FCO)
    pon(DA, F.get(DA) or R.get(DA), "flu" if F.get(DA) else "res")
    if F.get(DA) and R.get(DA) and cuadra(F[DA][0], R[DA][0], 0):
        buenas.add(DA)
    for m in (FCO, CX, DIV, REC):
        pon(m, F.get(m), "flu")
    pon(SBC, F.get(SBC) or R.get(SBC), "flu" if F.get(SBC) else "res")
    if F.get(SBC) and R.get(SBC) and cuadra(F[SBC][0], R[SBC][0], 0):
        buenas.add(SBC)
    # balance
    for m in (CAJA, FC, AT, ARR, DCP, DLP):
        pon(m, B.get(m), "bal")
    if CAJA in v and F.get("fin") and abs(F["fin"][0] * U["flu"] - v[CAJA][0]) <= max(0.02, 0.002 * v[CAJA][0]):
        buenas.add(CAJA)
    if AT in v:
        buenas |= {AT, PN}; n, x = B.get("nci"), B.get("dom")
        if not x and B.get("pn"):
            x = (B["pn"][0] - (n[0] if n else 0), B["pn"][1] - (n[1] if n else 0), B["pn"][2] + (" − minoritarios" if n else ""))
        pon(PN, x, "bal")
    # partidas que el balance no tiene: son cero solo si el balance cuadra y tampoco aparecen en los flujos
    if AT in buenas:
        cero = lambda txt: (0.0, 0.0, txt, pag["bal"])
        sin_deuda = not re.search(r"borrowing|\bloans?\b|overdraft|\bdebt\b|\bbonds?\b|bank|financial liabilit|notes payable|commercial paper", norm(es["bal"].txt), re.I) and not (("flu" in es) and re.search(r"(proceeds|repayment|drawdown).{0,30}(borrowing|loan|debt|facilit)", norm(es["flu"].txt), re.I))
        if DCP not in v and DLP not in v:
            if sin_deuda:
                v[DCP] = v[DLP] = cero("sin deuda en el balance ni en los flujos"); buenas |= {DCP, DLP}
        else:
            for m in (DCP, DLP):
                if m not in v:
                    v[m] = cero("no figura"); dudas[m] = "el balance no la separa: puede estar en otra partida o en las notas"
        if ARR not in v and not re.search(r"lease", norm(es["bal"].txt), re.I) and not re.search(r"lease liabilit", todo, re.I):
            v[ARR] = cero("no figura"); buenas.add(ARR)
        if FC not in v and not re.search(r"goodwill[^\n]{0,60}\d,\d{3}", todo, re.I):
            v[FC] = cero("no figura"); buenas.add(FC)
    # dinero de clientes: algunas empresas publican su caja propia («underlying cash»), que es la que vale para valorar
    propia = None
    for i, tx in enumerate(llano):
        if re.search(r"underlying (free )?cash ?flow", tx[:900], re.I) and re.search(r"underlying (free )?cash.{0,40}end of", tx, re.I | re.S):
            tb = Tabla(col(i), anio)
            if tb.ok:
                f1, f2 = tb.buscar(r"underlying (free )?cash.{0,40}end of"), tb.buscar(r"net (underlying )?(free )?cash flows?.{0,20}operating activities")
                if f1:
                    propia = {CAJA: (f1[-1][3] * U["flu"], f1[-1][4] * U["flu"], f1[-1][2], i + 1)}
                    if f2:
                        propia[FCO] = (f2[-1][3] * U["flu"], f2[-1][4] * U["flu"], f2[-1][2], i + 1)
    m = re.search(r"(?:year|months|weeks) ended (\d{1,2}) (" + "|".join(MESES) + r") " + str(anio), todo, re.I)
    webs = re.findall(r"(?:https?://)?(www\.[a-z0-9\-]+(?:\.[a-z]{2,}){1,2})", todo.lower())
    cruce = {m for m, x in v.items() for k in ("bal", "flu") if k in es and not es[k].cruza and x[3] == pag[k] and m not in (V, EB, GF, NI, BAI, TAX, BPA)}
    return {"acc_ok": acc_ok, "dudas": dudas, "sin_cruce": cruce, "divisa": div, "v": v, "suma": buenas, "propia": propia, "cierre": (MESES.index(m.group(2).lower()) + 1) if m else None, "webs": webs}


# ---------------------------------------------------------------- varios informes → serie
def serie(infs: dict[int, dict]) -> tuple[dict, dict, dict]:
    """({métrica: {año: valor}}, {métrica: origen}, {métrica: {año: motivo del asterisco}})"""
    val, orig, ast = {}, {}, {}
    ult = max(infs)
    if any(i["propia"] for i in infs.values()):                 # caja propia en vez de la que incluye dinero de clientes
        for y, i in infs.items():
            for m, x in (i["propia"] or {}).items():
                viejo = i["v"].get(m)
                i["v"][m] = x; i["suma"].discard(m)
                if viejo:
                    i.setdefault("aj", {})[m] = f"sin el dinero de clientes, según la propia empresa (en el estado oficial, {viejo[0]:.2f} M)"
    hayp = any(i["propia"] for i in infs.values())
    for m in ORDEN:
        for y in range(min(infs) - 1, ult + 1):
            a, s = infs.get(y, {}).get("v", {}).get(m), infs.get(y + 1, {}).get("v", {}).get(m)
            p = infs.get(y - 1, {}).get("v", {}).get(m)
            fl = 0.011 if m == BPA else 0.03
            ig = lambda q, r: abs(q - r) <= max(fl if m != BPA else 0.0006, 0.005 * abs(r))
            if a is None and s is None:
                continue
            x = a or (s[1], None, s[2], s[3])
            v0, por = x[0], None
            if a and s:
                if not ig(a[0], s[1]):
                    v0 = (max if m in PRUDENTE_ALTO else min)(a[0], s[1])
                    por = f"el informe de {y} dice {a[0]:.4g} y el de {y + 1}, {s[1]:.4g}; se usa el más conservador"
            elif a:
                # último ejercicio (o informe suelto): que la fila sea la misma que ya cuadró el año anterior, o que sumen las cuentas
                if not (p and ig(p[0], a[1])) and m not in infs[y]["suma"]:
                    por = "solo aparece en un informe y no se ha podido contrastar"
            elif not (y + 1 in infs and (m in infs[y + 1]["suma"] or (infs.get(y + 2, {}).get("v", {}).get(m) and ig(s[0], infs[y + 2]["v"][m][1])))):
                por = "solo aparece como comparativo en un informe"
            aj = (infs.get(y, {}).get("aj") or {}).get(m) or ((infs.get(y + 1, {}).get("aj") or {}).get(m) and "sin el dinero de clientes, según la propia empresa")
            if hayp and m in (CAJA, FCO):
                sinp = [z for z, i in ((y, a), (y + 1, s)) if i and not (infs[z]["propia"] or {}).get(m)]
                if len(sinp) == 1 and a and s:                  # un informe da la caja propia y el otro la total: manda la propia
                    v0, por = (s[1] if sinp[0] == y else a[0]), None
                    aj = "sin el dinero de clientes, según la propia empresa"
                elif sinp and not aj:
                    aj = "incluye dinero de clientes: ese informe no da la cifra sin él"
            if m in infs.get(y, infs.get(y + 1, {})).get("sin_cruce", ()):
                por = "; ".join(z for z in (por, "no se ha podido cruzar con los otros estados del informe") if z)
            por = "; ".join(z for z in (aj, por, infs.get(y, infs.get(y + 1, {})).get("dudas", {}).get(m)) if z) or None
            val.setdefault(m, {})[y] = v0
            if por:
                ast.setdefault(m, {})[y] = por
            orig[m] = f"PDF, «{x[2][:90]}»"
    return val, orig, ast


def derivadas(t: dict, anios):
    g = lambda m, a: t.get(m, {}).get(a)

    def calc(m, f):
        for a in anios:
            try:
                t.setdefault(m, {}).setdefault(a, f(a))
            except (TypeError, ZeroDivisionError):
                pass
    calc(ACC, lambda a: g(NI, a) / g(BPA, a))
    calc(FCF, lambda a: g(FCO, a) - g(CX, a)); calc(DT, lambda a: (g(DCP, a) or 0) + g(DLP, a)); calc(DN, lambda a: g(DT, a) - g(CAJA, a)); calc(EBITDA, lambda a: g(EB, a) + g(DA, a))
    calc("Margen operativo %", lambda a: 100 * g(EB, a) / g(V, a)); calc("Margen neto %", lambda a: 100 * g(NI, a) / g(V, a)); calc("Margen FCF %", lambda a: 100 * g(FCF, a) / g(V, a))
    calc("ROE %", lambda a: 100 * g(NI, a) / g(PN, a)); calc("Deuda neta / EBITDA", lambda a: g(DN, a) / g(EBITDA, a)); calc("FCF / acción", lambda a: g(FCF, a) / g(ACC, a))


def texto_num(m, v):
    if v is None:
        return ""
    if m == BPA:
        s = f"{v:.4f}".rstrip("0"); s += "0" * max(0, 2 - len(s.split(".")[1]))
    elif m.startswith("Acciones"):
        s = f"{v:.1f}"
    elif m.endswith("%") or m in ("FCF / acción", "Deuda neta / EBITDA"):
        s = f"{v:.2f}"
    else:
        s = f"{v:.{0 if abs(v) >= 1000 else 2}f}"
    return s.replace(".", ",")


# ---------------------------------------------------------------- último informe en la web de la empresa
def descargar(url, tope=60_000_000):
    r = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=40)
    return r.read(tope), r.headers.get_content_type(), r.geturl()


def buscar_informe(webs: list[str], anio: int, tomar=descargar, log=print):
    """(bytes del PDF, url) del informe anual de `anio` en la web de la empresa, o None. Como mucho 8 páginas, respetando robots.txt."""
    cuenta = {}
    for w in webs:
        if not re.search(r"frc\.org|gov\.uk|londonstock|linkedin|computershare|equiniti|signalshares|sharegateway|deloitte|kpmg|bdo|grantthornton|theqca", w):
            cuenta[w] = cuenta.get(w, 0) + 1
    if not cuenta:
        return None
    dom = max(cuenta, key=cuenta.get); raiz = dom.removeprefix("www.")
    rb = urllib.robotparser.RobotFileParser()
    try:
        rb.parse(tomar(f"https://{dom}/robots.txt")[0].decode("utf-8", "ignore").splitlines())
    except urllib.error.HTTPError as e:
        if e.code not in (404, 410):
            log(f"  {dom} no deja leer su robots.txt ({e.code}); no sigo"); return None
        rb.parse([])                                            # no tiene: sin restricciones
    except Exception as e:
        log(f"  No puedo leer el robots.txt de {dom} ({e}); no sigo"); return None
    propio = lambda u: (urllib.parse.urlparse(u).scheme == "https" and (h := urllib.parse.urlparse(u).hostname or "") and (h == raiz or h.endswith("." + raiz)))
    cola, vistas, n = [f"https://{dom}/investors/", f"https://{dom}/"], set(), 0
    while cola and n < 8:
        u = cola.pop(0)
        if u in vistas or not propio(u) or not rb.can_fetch(UA, u):
            continue
        vistas.add(u); n += 1
        try:
            cuerpo, tipo, u = tomar(u)
        except Exception:
            continue
        if tipo != "text/html":
            continue
        h = re.sub(r"(?is)<(script|style).*?</\1>", " ", cuerpo.decode("utf-8", "ignore"))
        cand, sigue = [], []
        for m in re.finditer(r"""(?is)<a\b[^>]*?href=["']([^"'#]+)["'][^>]*>(.*?)</a>""", h):
            url = urllib.parse.urljoin(u, html.unescape(m.group(1)))
            limpio = lambda z: re.sub(r"\s+", " ", html.unescape(re.sub(r"(?s)<[^>]*>|^[^<]*>", " ", z))).strip()
            propioTxt = limpio(m.group(2)) + " " + urllib.parse.unquote(url.rsplit("/", 1)[-1]).replace("-", " ").replace("_", " ")
            antes = limpio(h[max(0, m.start() - 1500):m.start()])[-70:]
            rx = rf"annual (?:financial )?report[^\d]{{0,40}}(?:fy ?)?{anio}|{anio}[^\d]{{0,12}}annual (?:financial )?report"
            if re.search(rx, propioTxt, re.I) or re.search(rf"(?:{rx})\W*$", antes, re.I):
                cand.append(url)
            elif re.search(r"investor|annual.report|reports?.(and|&).(accounts|presentations|results)|financial.(reports|results)", propioTxt + " " + url, re.I) and propio(url) and not url.lower().endswith(".pdf"):
                sigue.append(url)
        for c in cand[:3]:
            if not propio(c) or not rb.can_fetch(UA, c):
                continue
            try:
                b, _, fin = tomar(c)
            except Exception:
                continue
            if b[:5] == b"%PDF-":
                return b, fin
        cola = sigue[:6] + cola
    log(f"  El informe de {anio} no aparece en {dom}")
    return None


def toca(cierre: int | None, ult: int, hoy: dt.date) -> bool:
    """¿Debería estar ya publicado el informe siguiente? (5 meses después del cierre)"""
    m = (cierre or 12) + 5
    return hoy >= dt.date(ult + 1 + (m - 1) // 12, (m - 1) % 12 + 1, 1)


# ---------------------------------------------------------------- carpeta
def anuales(carpeta: Path, nombre: str) -> dict[int, Path]:
    out = {}
    for p in sorted(carpeta.glob("*.pdf")):
        m = re.fullmatch(rf"{re.escape(nombre)}_(?:(?:10K|20F|40F|AR|ESEF)_)?(\d{{4}})(?:_[a-z]{{2}})?", p.stem)
        if m and (int(m.group(1)) not in out or p.stat().st_size > out[int(m.group(1))].stat().st_size):
            out[int(m.group(1))] = p
    for p in sorted(carpeta.glob("*.pdf")):                     # nombres puestos a mano («Anual report 2024.pdf»); los controles de lectura descartan lo que no cuadre
        ys = re.findall(r"(?<!\d)20\d\d(?!\d)", p.stem)
        if len(set(ys)) == 1 and int(ys[0]) not in out and re.search(r"annual|anual|\bar\b|10-?k|20-?f|financial.?statements", p.stem, re.I) and not re.search(r"\b(q[1-4]|[1-4]q|h[12]|[12]h|half|interim|quarter\w*|results|presentation)\b", p.stem.replace("_", " "), re.I):
            out[int(ys[0])] = p
    return out


def leer_uno(a):
    avisos = []
    try:
        return informe(a[0], a[1], avisos.append), avisos
    except Exception as e:
        return None, avisos + [f"  no se ha podido leer ({type(e).__name__}: {e})"]


def completar(carpeta: Path, simular=False, web=True, comparar=False, hoy=None, log=print, paralelo=False) -> dict:
    """Devuelve {'escrito': bool, 'faltan': [métricas básicas que siguen sin salir], 'asteriscos': n}"""
    nombre, hoy = carpeta.name.removesuffix(SUFIJO).strip(), hoy or dt.date.today()
    ruta = next(iter(carpeta.glob("*_datos.csv")), None)
    filas = cab = anios0 = None
    if ruta:
        filas, cab, anios0 = leer_csv(ruta)
        por = {f[0].strip(): f for f in filas[1:] if f}
        nec = [V, EB, NI, BPA, TAX, GF, DA, CX, CAJA, FCO, PN]
        hueco = [m for m in nec if m not in por or not (por[m][len(anios0)] or "").strip()]
        if not all((por.get(m) or [""] * 99)[len(anios0)].strip() for m in (DLP, )) and not (por.get(DT) or [""] * 99)[len(anios0)].strip():
            hueco.append(DT)
        if not hueco and not comparar:
            log(f"{nombre}: el CSV ya está completo"); return {"escrito": False, "faltan": [], "asteriscos": 0}
    pdfs, infs = anuales(carpeta, nombre), {}
    if ruta:
        pdfs = {y: p for y, p in pdfs.items() if min(anios0) <= y <= max(anios0) + 1}
    lista = sorted(pdfs)[-6:]
    if paralelo and len(lista) > 1:
        from concurrent.futures import ProcessPoolExecutor
        with ProcessPoolExecutor(min(4, len(lista), max(1, (os.cpu_count() or 2) - 1))) as ex:
            rs = list(ex.map(leer_uno, [(pdfs[y], y) for y in lista]))
    else:
        rs = [leer_uno((pdfs[y], y)) for y in lista]
    for y, (r, avisos) in zip(lista, rs):
        log(f"{nombre} {y}: {pdfs[y].name}")
        for x in avisos:
            log(x)
        if r:
            infs[y] = r
    if infs and web and not ruta and toca(infs[max(infs)]["cierre"], max(pdfs), hoy):
        y = max(pdfs) + 1
        log(f"{nombre}: el informe de {y} ya debería estar publicado; lo busco en la web de la empresa")
        b = buscar_informe([w for i in infs.values() for w in i["webs"]], y, log=log)
        if b:
            with tempfile.TemporaryDirectory() as td:
                tmp = Path(td) / f"{nombre}_AR_{y}.pdf"
                tmp.write_bytes(b[0])
                try:
                    r = informe(tmp, y, log)
                except Exception as e:
                    log(f"  no se ha podido leer ({e})"); r = None
                if r and all(m in r["v"] for m in NUCLEO[:3]):
                    infs[y] = r; log(f"  Encontrado: {b[1]}")
                    if not simular:
                        shutil.copyfile(tmp, carpeta / tmp.name)
                        fu = next(iter(carpeta.glob("*_fuentes.md")), None)
                        if fu:
                            fu.write_text(fu.read_text(encoding="utf-8").rstrip("\n") + f"\n| {y} | AR | {hoy} | [Web de la empresa]({b[1]}) |\n", encoding="utf-8")
    if not infs:
        return {"escrito": False, "faltan": list(NUCLEO), "asteriscos": 0}
    ds = [i["divisa"] for i in infs.values() if i["divisa"]]
    div = max(set(ds), key=ds.count) if ds else None
    infs = {y: i for y, i in infs.items() if i["divisa"] in (div, None)}
    # solo años seguidos hasta el último
    t, orig, ast = serie(infs)
    if comparar:
        return contraste(por, anios0, t, ast, log)
    if ruta:
        return rellenar(ruta, filas, cab, anios0, t, orig, ast, carpeta, simular, log)
    anios = [a for a in range(min(infs) - 1, max(infs) + 1) if all(a in t.get(m, {}) for m in (V, NI))]
    faltan = [m for m in NUCLEO if not any(a in t.get(m, {}) for a in anios[-2:])]
    if len(anios) < 2 or faltan:
        log(f"{nombre}: no salen {', '.join(faltan) or 'dos ejercicios'}; no escribo el CSV"); return {"escrito": False, "faltan": faltan or list(NUCLEO), "asteriscos": 0}
    if div is None:
        log(f"{nombre}: no se sabe la divisa; no escribo el CSV"); return {"escrito": False, "faltan": ["divisa"], "asteriscos": 0}
    if not any(infs[y]["acc_ok"] for y in sorted(infs)[-2:]):
        log(f"{nombre}: el beneficio y el BPA no casan con ningún número de acciones de los dos últimos informes; no me fío y no escribo el CSV")
        return {"escrito": False, "faltan": ["contrastar"], "asteriscos": 0}
    derivadas(t, anios)
    out = [[f"Métrica ({div} millones salvo indicado)"] + [str(a) for a in anios] + ["Concepto XBRL"]]
    for m in ORDEN:
        if any(t.get(m, {}).get(a) is not None for a in anios):
            out.append([m] + [texto_num(m, t[m].get(a)) for a in anios] + [concepto(orig.get(m, "calculado"), {a: s for a, s in ast.get(m, {}).items() if a in anios})])
    return guardar(carpeta / f"{nombre}_datos.csv", out, carpeta, simular, log, f"cifras de {anios[0]} a {anios[-1]} leídas de los PDF y contrastadas entre sí")


concepto = lambda o, a: o + "".join(f" | * {y}: {s}" for y, s in sorted(a.items()))


def guardar(ruta, filas, carpeta, simular, log, que):
    n = sum(f[-1].count(" | * ") for f in filas)
    for f in filas:
        log("  " + " ; ".join(f))
    if simular:
        log("  (simulación: no se ha escrito nada)")
    else:
        if ruta.exists():
            shutil.copyfile(ruta, ruta.with_suffix(".csv.bak"))
        with ruta.open("w", newline="", encoding="utf-8-sig") as fh:
            csv.writer(fh, delimiter=";").writerows(filas)
        fu = next(iter(carpeta.glob("*_fuentes.md")), None)
        if fu:
            fu.write_text(fu.read_text(encoding="utf-8").rstrip("\n") + f"\n\nNota {dt.date.today()}: {que}. Con asterisco (ver la última columna del CSV): {n}.\n", encoding="utf-8")
    return {"escrito": not simular, "faltan": [], "asteriscos": n}


def de_fiar(m: str, of: dict, leido: dict, ventas: dict, origen: str) -> str | None:
    """Motivo para NO completar una línea de un CSV que ya existe, o None si es de fiar."""
    if m in (DCP, DLP, DT, ARR, FC) and not any(leido.values()):
        return "un cero sacado de un PDF puede ser solo que no se ha encontrado la línea"
    if m in (DCP, DLP) and re.search(r"other .*(financial )?liabilities|payables", origen, re.I):
        return "la línea mezcla deuda con otros pasivos"
    com = [y for y in of if of[y] is not None and leido.get(y) is not None]
    if com and sum(abs(of[y] - leido[y]) <= max(0.6, 0.05 * abs(of[y])) for y in com) < 0.75 * len(com):
        return "en los años que ya tienen cifra, el PDF da otra cosa"
    peso = lambda s: sorted(abs(s[y]) / ventas[y] for y in s if s[y] and ventas.get(y))
    a, b = peso(of), peso({y: x for y, x in leido.items() if of.get(y) is None})
    if a and b and m not in (REC, TAX, BAI, FCO, DIV, DCP, DLP, CAJA) and (b[-1] > 4 * a[-1] or b[0] < a[0] / 4):
        return "salto demasiado grande frente a los años que ya tienen cifra"
    return None


def rellenar(ruta, filas, cab, anios, t, orig, ast, carpeta, simular, log):
    """Solo celdas vacías, y solo en los años en que las ventas y el beneficio del PDF coinciden con los oficiales."""
    por = {f[0].strip(): f for f in filas[1:] if f}
    of = lambda m, a: num_csv(por[m][1 + anios.index(a)]) if m in por else None
    vale = [a for a in anios if all(of(m, a) is not None and a in t.get(m, {}) and abs(of(m, a) - t[m][a]) <= max(0.6, 0.005 * abs(of(m, a))) for m in (V, NI))]
    puestos = {}
    try:                                                        # líneas que una revisión a mano retiró: {"Empresa": ["Deuda LP", …]}
        fuera = json.loads((carpeta.parent / "_herramientas" / "no_completar.json").read_text(encoding="utf-8-sig")).get(carpeta.name.removesuffix(SUFIJO).strip(), [])
    except (OSError, ValueError, AttributeError):
        fuera = []
    for m in [x for x in ORDEN if x in orig and x not in fuera]:
        no = de_fiar(m, {a: of(m, a) for a in vale}, {a: t[m][a] for a in vale if a in t.get(m, {})}, {a: of(V, a) for a in vale}, orig[m])
        if no:
            if any(of(m, a) is None and a in t.get(m, {}) for a in vale):
                log(f"  {m}: no se completa ({no})")
            continue
        if m == GF and re.search(r"\bnet\b", orig[m], re.I):
            ast.setdefault(m, {}).update({a: "neto de ingresos financieros" for a in vale if a in t[m]})
        for a in vale:
            if a in t.get(m, {}) and of(m, a) is None and (t[m][a] or m not in (DCP, DLP, DT, ARR, FC)):
                if m not in por:
                    por[m] = [m] + [""] * len(anios) + [""]; filas.append(por[m])
                por[m][1 + anios.index(a)] = texto_num(m, t[m][a]); puestos.setdefault(m, []).append(a)
    if not puestos:
        log(f"{carpeta.name}: los PDF no aportan nada que falte en el CSV"); return {"escrito": False, "faltan": [], "asteriscos": 0}
    for m, ys in puestos.items():
        por[m][-1] = concepto((por[m][-1] + " / " if por[m][-1] not in ("", "—") else "") + orig[m] + " (" + ", ".join(map(str, ys)) + ")", {a: s for a, s in ast.get(m, {}).items() if a in ys})
    return guardar(ruta, filas, carpeta, simular, log, "completado desde los PDF: " + "; ".join(f"{m} ({', '.join(map(str, ys))})" for m, ys in puestos.items()))


def contraste(por, anios, t, ast, log):
    bien = mal = conast = 0
    for m in ORDEN:
        for a in anios:
            o, p = (num_csv(por[m][1 + anios.index(a)]) if m in por else None), t.get(m, {}).get(a)
            if o is None or p is None:
                continue
            if abs(o - p) <= max(0.006 if m == BPA else 0.6, 0.006 * abs(o)):
                bien += 1
            else:
                mal += 1; e = a in ast.get(m, {}); conast += e
                log(f"  ≠ {m} {a}: oficial {o:g} · PDF {p:.4g}{'  (con asterisco)' if e else ''}")
    log(f"  Coinciden {bien} de {bien + mal}; de las que no, {conast} llevaban asterisco")
    return {"escrito": False, "faltan": [], "asteriscos": 0, "bien": bien, "mal": mal, "mal_ast": conast}


LECTOR = "1"      # subirlo solo cuando el lector sepa leer algo más: obliga a releer todas las empresas (una hora)


def huella(carpeta: Path) -> str:
    """Cambia si cambian los PDF, el CSV o LECTOR: así el repaso no relee lo que ya miró."""
    h = hashlib.sha1(LECTOR.encode())
    for p in sorted(carpeta.iterdir()):
        if p.suffix.lower() == ".pdf" or p.name.endswith("_datos.csv"):
            s = p.stat(); h.update(f"{p.name}|{s.st_size}|{int(s.st_mtime)}".encode())
    return h.hexdigest()


def repasar(base: Path, memoria: Path, simular=False, uno=None, log=print) -> list[str]:
    """Repasa TODAS las empresas y completa lo que les falte. Devuelve las que han cambiado."""
    uno = uno or (lambda c: completar(c, simular, log=log, paralelo=True))
    try:
        visto = json.loads(memoria.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        visto = {}
    cambian = []
    for c in sorted(base.iterdir()):
        if not c.is_dir() or c.name[:1] in "_." or not c.name.endswith(SUFIJO) or visto.get(c.name) == huella(c):
            continue
        try:
            r = uno(c)
        except Exception as e:           # una carpeta rara no para el repaso; se reintenta en el siguiente
            log(f"{c.name}: no se ha podido repasar ({e})"); continue
        if r.get("escrito"):
            cambian.append(c.name)
        if not simular:
            visto[c.name] = huella(c)
            memoria.parent.mkdir(exist_ok=True); memoria.write_text(json.dumps(visto, ensure_ascii=False), encoding="utf-8")
    return cambian


def main():
    ap = argparse.ArgumentParser(description="Completa desde los PDF las cifras que faltan en el CSV de una empresa.")
    ap.add_argument("empresa", nargs="?"); ap.add_argument("--todas", action="store_true", help="Repasa todas las empresas"); ap.add_argument("--carpeta", type=Path, default=CARPETA_BASE)
    ap.add_argument("--simular", action="store_true"); ap.add_argument("--sin-web", action="store_true"); ap.add_argument("--comparar", action="store_true")
    a = ap.parse_args()
    if a.todas:
        r = repasar(a.carpeta, Path.home() / ".mi-cartera" / "repaso.json", a.simular)
        print("Repaso:", len(r), "empresas completadas", ", ".join(r)); return
    if not a.empresa:
        ap.error("di la empresa o usa --todas")
    c = a.carpeta / (a.empresa + SUFIJO)
    if not c.is_dir():
        sys.exit(f"No existe {c}")
    r = completar(c, a.simular, not a.sin_web, a.comparar, paralelo=True)
    print("Resultado:", r)


if __name__ == "__main__":
    main()
