#!/usr/bin/env python3
"""
completar_cifras.py — Saca de los PDF de una empresa las cifras que ninguna fuente automática da (SEC o registro europeo), sin pedir nada.

  · Si no hay <Empresa>_datos.csv, lo crea. Si lo hay pero con huecos, rellena SOLO los huecos: una cifra oficial nunca se cambia.
  · Si falta el último informe, lo busca en la web de la propia empresa (la dirección sale de sus PDF).

Cómo se contrasta cada cifra (las que no pasan ningún control llevan asterisco y su explicación)
  1) Cada informe trae su ejercicio y el anterior: la cifra debe repetirse en el informe del año contiguo.
  2) Las cuentas tienen que sumar: BAI − impuestos = beneficio, activo = pasivo + patrimonio, flujos = variación de caja…
  Si dos informes discrepan se usa el valor más conservador, con asterisco.

Uso:  python completar_cifras.py "Fonix Mobile" [--simular] [--sin-web] [--comparar]
      --comparar  no escribe: enseña en qué se diferencia lo leído de los PDF del CSV oficial (para medir la fiabilidad)
Requisitos: pip install pypdf
"""
from __future__ import annotations

import argparse, csv, datetime as dt, html, re, shutil, sys, unicodedata, urllib.parse, urllib.request, urllib.robotparser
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
    partes, cel = re.split(r"\s{2,}", ln.strip()), []
    while len(partes) > 1 and CELDA.fullmatch(partes[-1].strip()):
        cel.insert(0, partes.pop().strip())
    etq = " ".join(partes)
    toks = etq.split(" ")                                       # importes separados por un solo espacio
    while len(toks) > 1 and CELDA.fullmatch(toks[-1]) and not (cel and re.fullmatch(r"-|\d{4}", toks[-1])):
        cel.insert(0, toks.pop())
    return re.sub(r"^[-•*]\s*", "", " ".join(toks)).strip(), cel


class Tabla:
    """Un estado financiero: filas (sección, etiqueta, valor del año, valor del anterior)."""

    def __init__(self, texto: str, anio: int):
        self.txt, self.filas, self.divisa, self.escala = texto, [], None, None
        ls = [norm(x) for x in texto.splitlines()]
        brutas = [cortar(x) for x in ls if x.strip()]
        cuenta = {}
        for _, c in brutas:
            if len(c) >= 2 and any(len(re.sub(r"\D", "", x)) > 2 for x in c):
                cuenta[len(c)] = cuenta.get(len(c), 0) + 1
        orden = [re.findall(r"(?<!\d)20\d\d(?!\d)", x) for x in ls]
        ys = next((o for o in orden if len(o) >= 2 and str(anio) in o and str(anio - 1) in o and o.index(str(anio)) != o.index(str(anio - 1))), None)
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
        for etq, c in brutas:
            if len(c) == n + 1 and re.fullmatch(r"\d{1,2}(?:\.\d)?", c[0]):
                c = c[1:]
            if len(c) != n:
                if not c or len(c) == 1 and re.fullmatch(r"\d{1,2}", c[0]):
                    m = re.search(r"(operating|investing|financing) activities", etq, re.I)
                    sec = m.group(1).lower() if m and not re.match(r"net", etq, re.I) else sec
                    b = re.match(r"(non-current|current|total)? ?(assets|liabilities|equity)\b", etq, re.I)
                    sec = b.group(0).lower() if b else sec
                previa = etq if not c else ""
                continue
            larga = (previa + " " + etq).strip() if previa and (etq[:1].islower() or previa.endswith((",", "/", "and", "of", "to"))) else etq
            self.filas.append((sec, etq, larga, valor(c[ca]), valor(c[cp]), valor(c[ca], True), valor(c[cp], True), c[ca]))
            previa = ""

    def buscar(self, patron, sec=None, no=None):
        rx, rn = re.compile(patron, re.I), re.compile(no, re.I) if no else None
        return [f for f in self.filas if (rx.match(f[1]) or rx.match(f[2])) and not (rn and rn.search(f[2])) and (sec is None or f[0] in sec) and f[3] is not None and f[4] is not None]


def unidad(txt: str):
    """(divisa, factor a millones) según lo que declara la página."""
    t = norm(txt)
    sim = {"£": "GBP", "€": "EUR", "$": "USD", "us$": "USD", "a$": "AUD", "c$": "CAD"}
    m = re.search(r"(US\$|A\$|C\$|[£€$]|\b(?:GBP|EUR|USD|CHF|SEK|NOK|DKK|PLN|AUD|CAD)\b)\s?('?000s?\b|k\b|m\b|mn\b|millions?\b|thousands?\b|in thousands|in millions)", t, re.I)
    if not m:
        m = re.search(r"\b(?:in )?(thousands|millions) of (US\$|[£€$]|euros?|GBP|EUR|USD|CHF|SEK|NOK|DKK|PLN)", t, re.I)
        if not m:
            return None, None
        d, e = m.group(2), m.group(1)
    else:
        d, e = m.group(1), m.group(2)
    d = sim.get(d.lower(), "EUR" if d.lower().startswith("euro") else d.upper())
    return d, 1.0 if re.search(r"m", e, re.I) and "thou" not in e.lower() else 1e-3


# ---------------------------------------------------------------- PDF
CLAVES = {
    "res": [r"\b(revenue|turnover|net sales|sales)\b", r"operating (profit|income|result)|profit from operations|\bebit\b", r"taxation|income tax|tax (expense|charge)", r"(profit|loss|income|earnings).{0,40}(for the|before)|net (profit|income)"],
    "bal": [r"total assets", r"cash and cash equivalent|cash at bank", r"(total|net).{0,30}(equity|liabilities)|net assets", r"payables"],
    "flu": [r"operating activities", r"investing activities", r"financing activities", r"cash and cash equivalents?"],
}
TITULO = {"res": r"(statement|account)s? of (total )?(comprehensive )?(income|profit)|income statement|profit (and|or|&) loss",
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
    """Elige la página de cada estado: la que reúne más filas propias de él, con su título y los dos años (la primera a igualdad: el consolidado)."""
    out = {}
    for tipo, cl in CLAVES.items():
        cand = []
        for i, t in enumerate(llano):
            pts = sum(bool(re.search(r, t, re.I)) for r in cl)
            cab = t[:700]
            tit = bool(re.search(TITULO[tipo], cab, re.I))
            if pts >= 3 and str(anio) in t and str(anio - 1) in t and len(re.findall(r"\d[\d,.]{2,}", t)) >= 16:
                malo = bool(re.search(r"underlying cash|parent company|company (statement|balance|income)|five.year|auditor'?s' report", cab, re.I)) and not re.search(r"consolidated|group", cab, re.I)
                cand.append((-(pts + 3 * tit + 2 * bool(re.search(r"consolidated|group", cab, re.I)) - 4 * malo), i))
        mejor = None
        for _, i in sorted(cand)[:4]:
            for extra in ((), (i + 1,)):                       # el estado puede seguir en la página siguiente
                if extra and i + 1 >= len(llano):
                    continue
                tb = Tabla("\n".join([columnas(i)] + [columnas(j) for j in extra]), anio)
                if not tb.ok:
                    continue
                d = leer(tipo, tb)
                pts = len(d) + (0 if extra else 0.5)
                if mejor is None or pts > mejor[0]:
                    tb.pag, tb.d = i + 1, d
                    tb.divisa, tb.escala = unidad(tb.txt)
                    mejor = (pts, tb)
        if mejor:
            out[tipo] = mejor[1]
    return out


# ---------------------------------------------------------------- filas → cifras   (cada cifra: (año, anterior, etiqueta))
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
        una(V, r"(total |group |net )*(revenues?|turnover|sales)( from .*)?$", no=r"cost of|adjusted|underlying")
        una(EB, r"(group |total |statutory )?(operating (profit|\(?loss\)?|income|result)|profit from operations|(profit|result) from operating activities|ebit\b)", no=no)
        una(GF, r"(finance|financial|interest) (costs?|expenses?|payable)|interest expense", absol=True)
        una(BAI, r"(group )?(profit|\(?loss\)?|income|earnings|result)[ /()a-z]{0,12} (before|on ordinary activities before) (income )?tax", no=r"adjusted|underlying|interest")
        una(TAX, r"(total )?(income )?(tax|taxation)( |$|\()|(corporation|income) tax|tax (expense|charge|on)", no=r"before|after|credit.*r&d|r&d|deferred")
        una("nci", r"(attributable to )?(the )?(non-controlling|minority) interests?")
        una("dom", r"(profit |attributable |- )*(attributable )?(to )?(the )?(owners|equity holders|equity shareholders|shareholders|ordinary shareholders)( of .*)?$", no=r"adjusted|per share|dividend")
        una("res", r"(total )?(comprehensive )?(net )?(profit|\(?loss\)?|income|result|earnings)[ /()a-z]{0,14}(for the (financial )?(year|period)|after tax(ation)?)|net (profit|income|result|earnings)$|retained profit for", no=r"before|other comprehensive|adjusted|per share|continuing|discontinued")
        for met, rx in ((BPA, r"(- ?)?(diluted|basic and diluted|(earnings|profit|loss|income).{0,40}(diluted))"), ("BPA básico", r"(- ?)?(basic|(earnings|profit|loss|income) per .{0,30}basic)")):
            fs = [f for f in t.buscar(rx, no=r"adjusted|underlying|headline|weighted|number") if f[5] is not None and 0 < abs(f[5]) < 5000]
            if fs:
                f = fs[0]
                pen = re.search(r"\(?(pence|cents)\)?|\(p\)|\(c\)", t.txt, re.I) and not re.search(r"p|c", f[7], re.I)
                d[met] = (f[5] / 100, f[6] / 100, f[2]) if pen else (f[5], f[6], f[2])
        suma(DA, r"(depreciation|amortisation|amortization)", no=r"before")
        una(SBC, r"(share|equity|stock)[- ]based (payment|compensation)", no=r"before", absol=True)
    elif tipo == "bal":
        una(AT, r"total assets$")
        una(CAJA, r"cash( and (short.term deposits|cash equivalents?|bank balances?)| at bank)?")
        una(FC, r"goodwill")
        suma(ARR, r"(obligations under )?(current |non-current )?(lease|finance lease)s?( liabilit| oblig|$)|obligations under .*lease|lease liabilities")
        rd = r"((current|non-current|short.term|long.term|interest.bearing|bank|other|secured|unsecured) )*(borrowings?|loans?|bank (loans?|overdrafts?)|overdrafts?|debt|bonds?|loan notes|notes payable)( and .*)?"
        nl = r"receivable|to (associates|joint)|lease"
        cor = ("current liabilities",)
        suma(DCP, rd, cor, nl); suma(DLP, rd, ("non-current liabilities", "liabilities", "total liabilities"), nl)
        una("pas", r"total liabilities$")
        una("dom", r"(total )?(equity|shareholders' (equity|funds)|capital and reserves) attributable to|(total )?shareholders' (equity|funds)|equity attributable")
        una("nci", r"(non-controlling|minority) interests?")
        una("pn", r"(total equity|net assets)$")
        una("pyp", r"total (equity and liabilities|liabilities and equity)")
    else:
        op, fi, inv = ("operating",), ("financing",), ("investing",)
        una(FCO, r"net cash.{0,40}operating activities|net cash.{0,30}operations|cash flows? from operating activities|net cash (in|out)flow from operating", ultima=True)
        una("cfi", r"net cash.{0,40}investing activities", ultima=True)
        una("cff", r"net cash.{0,40}financing activities", ultima=True)
        una("ini", r"cash and cash equivalents.{0,25}(beginning|start|opening|1 )|opening cash|cash.*brought forward")
        una("fin", r"cash and cash equivalents.{0,25}(end|closing|31 |30 )|closing cash|cash.*carried forward")
        suma("fx", r"(effects?|impact|net|exchange|foreign).{0,40}(exchange|currency)", sec=None, absol=False, no=r"net cash.*activities")
        suma(DA, r"(depreciation|amortisation|amortization)", op)
        una(SBC, r"(share|equity|stock)[- ]based (payment|compensation)|share option", op, absol=True)
        suma(CX, r"(net )?((payments?|cash paid) (to acquire|for|on)|purchases? of|acquisitions? of|additions? to|investments? in|expenditure on|capital expenditure|capitali[sz]ed|capitali[sz]ation|development (costs|expenditure)|software)", inv,
             r"proceeds|disposal|subsidiar|business|associate|joint|financial assets|securities|deposits|shares|net of cash|contingent|investment propert")
        suma(DIV, r"(equity |interim |final |ordinary )*dividends? (paid|to )|payments? of dividends?|dividends?$", fi, r"non-controlling|minority|received")
        suma(REC, r"(purchase|repurchase|buy.?back|acquisition)s? of (own|treasury|ordinary|company)? ?(shares|share capital)|share (buy.?back|repurchase)|own shares (purchased|acquired)", fi)
    return d


def cuadra(a, b, tol=0.005):
    return a is not None and b is not None and abs(a - b) <= max(2.01, tol * abs(b))


def informe(ruta: Path, anio: int, log=print) -> dict | None:
    """{'divisa', 'v': {métrica: (año, anterior, etiqueta, pág.)}, 'suma': {métricas que cuadran con las demás cuentas}, …}; importes en millones."""
    llano, col = paginas(ruta)
    if sum(map(len, llano)) < 5000:
        log(f"  {ruta.name}: es una imagen sin texto; no se puede leer"); return None
    es = estados(llano, col, anio)
    if "res" not in es:
        log(f"  {ruta.name}: no encuentro la cuenta de resultados"); return None
    todo = "\n".join(llano)
    div, esc = next(((t.divisa, t.escala) for t in es.values() if t.escala), (None, None))
    if not esc:
        div, esc = unidad(todo)
    if not esc:
        log(f"  {ruta.name}: no declara en qué unidad van las cifras"); return None
    R, B, F = (dict(es[k].d) if k in es else {} for k in ("res", "bal", "flu"))
    pag = {k: t.pag for k, t in es.items()}
    v, buenas = {}, set()

    def pon(met, x, de):
        if x is not None and met not in v:
            v[met] = (x[0], x[1], x[2], pag.get(de))
    # resultados: BAI − impuestos = beneficio, y de ahí el atribuible
    b, t, n = R.get(BAI), R.get(TAX), R.get("res")
    if b and t:
        for s in (1, -1):
            if n and cuadra(b[0] + s * t[0], n[0], 0) and cuadra(b[1] + s * t[1], n[1], 0):
                R[TAX] = (-s * t[0], -s * t[1], t[2]); buenas |= {BAI, TAX, "res"}; break
        else:
            R[TAX] = (abs(t[0]), abs(t[1]), t[2])
    dom = R.get("dom")
    if dom and n and (abs(dom[0]) > abs(n[0]) * 1.5 or not dom[0]):
        dom = None
    if dom and R.get("nci") and n and cuadra(dom[0] + R["nci"][0], n[0], 0):
        buenas.add(NI)
    elif not dom and "res" in buenas and not R.get("nci"):
        buenas.add(NI)
    for m in (V, EB, GF, BAI, TAX):
        pon(m, R.get(m), "res")
    pon(NI, dom or n, "res")
    pon(BPA, R.get(BPA) or R.get("BPA básico"), "res")
    if NI in v and BPA in v and v[BPA][0]:                     # nº de acciones: el BPA debe salir de algún recuento de acciones del informe
        for x in {a_numero(z) for z in re.findall(r"(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,])", todo)}:
            for e in (1e-6, 1e-3):
                q = v[NI][0] * esc / (x * e) if x else 0
                dec = len((re.search(r"\.(\d+)", f"{v[BPA][0]:.6f}".rstrip("0")) or [0, ""])[1])
                if x * e > 1 and q and abs(q - v[BPA][0]) <= 0.51 * 10 ** -max(dec, 2) and (e == 1e-6) == (x >= 1e6):
                    buenas.add(BPA)
    # flujos: los tres suman la variación de caja
    c = [F.get(k) for k in (FCO, "cfi", "cff", "ini", "fin")]
    if all(c):
        fx = F.get("fx") or (0, 0, "")
        if any(cuadra(c[0][0] + c[1][0] + c[2][0] + e, c[4][0] - c[3][0], 0) for e in (0, fx[0])):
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
    if CAJA in v and F.get("fin") and cuadra(F["fin"][0], v[CAJA][0], 0):
        buenas.add(CAJA)
    if AT in v and B.get("pas"):
        p = B.get("pn") or B.get("dom") or tuple(v[AT][i] - B["pas"][i] for i in (0, 1)) + ("activo total − pasivo total",)
        if cuadra(p[0] + B["pas"][0], v[AT][0], 0):
            buenas.add(AT)
            calc = p[2].startswith("activo")
            if B.get("dom"):
                pon(PN, B["dom"], "bal"); buenas |= {PN} if B.get("nci") is None or cuadra(B["dom"][0] + B["nci"][0], p[0], 0) else set()
            elif not B.get("nci"):
                pon(PN, p, "bal")
                if not calc or any(cuadra(f[3], p[0], 0) and len(f[1]) < 3 for f in es["bal"].filas) or re.search(re.escape(f"{p[0]:,.0f}"), es["bal"].txt):
                    buenas.add(PN)
    elif B.get("dom") or B.get("pn") and not B.get("nci"):
        pon(PN, B.get("dom") or B.get("pn"), "bal")
    # partidas que el balance no tiene: son cero solo si el balance cuadra y tampoco aparecen en los flujos
    if AT in buenas and B.get("pas"):
        cero = lambda txt: (0.0, 0.0, txt, pag["bal"])
        sin_deuda = not re.search(r"borrowing|\bloans?\b|overdraft|\bdebt\b|\bbonds?\b", norm(es["bal"].txt), re.I) and not (("flu" in es) and re.search(r"(proceeds|repayment|drawdown).{0,30}(borrowing|loan|debt|facilit)", norm(es["flu"].txt), re.I))
        if DCP not in v and DLP not in v:
            if sin_deuda:
                v[DCP] = v[DLP] = cero("sin deuda en el balance ni en los flujos"); buenas |= {DCP, DLP}
        else:
            v.setdefault(DCP, cero("no figura")); v.setdefault(DLP, cero("no figura"))
        if ARR not in v and not re.search(r"lease", norm(es["bal"].txt), re.I) and not re.search(r"lease liabilit", todo, re.I):
            v[ARR] = cero("no figura"); buenas.add(ARR)
        if FC not in v and not re.search(r"goodwill[^\n]{0,60}\d,\d{3}", todo, re.I):
            v[FC] = cero("no figura"); buenas.add(FC)
    sin = {BPA}
    v = {m: ((x[0], x[1]) if m in sin else (x[0] * esc, x[1] * esc)) + x[2:] for m, x in v.items()}
    # dinero de clientes: algunas empresas publican su caja propia («underlying cash»), que es la que vale para valorar
    propia = None
    for i, tx in enumerate(llano):
        if re.search(r"underlying cash flow", tx[:900], re.I) and re.search(r"underlying cash.{0,40}end of", tx, re.I | re.S):
            tb = Tabla(col(i), anio)
            if tb.ok:
                f1, f2 = tb.buscar(r"underlying cash.{0,40}end of"), tb.buscar(r"net (underlying )?cash flows?.{0,20}operating activities", no=None)
                if f1:
                    propia = {CAJA: (f1[-1][3] * esc, f1[-1][4] * esc, f1[-1][2], i + 1)}
                    if f2:
                        propia[FCO] = (f2[-1][3] * esc, f2[-1][4] * esc, f2[-1][2], i + 1)
    m = re.search(r"(?:year|months|weeks) ended (\d{1,2}) (" + "|".join(MESES) + r") " + str(anio), todo, re.I)
    webs = re.findall(r"(?:https?://)?(www\.[a-z0-9\-]+(?:\.[a-z]{2,}){1,2})", todo.lower())
    return {"divisa": div, "v": v, "suma": buenas, "propia": propia, "cierre": (MESES.index(m.group(2).lower()) + 1) if m else None, "webs": webs}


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
            por = "; ".join(z for z in (aj, por) if z) or None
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
    except Exception:
        rb.parse([])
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
    return out


def completar(carpeta: Path, simular=False, web=True, comparar=False, hoy=None, log=print) -> dict:
    """Devuelve {'escrito': bool, 'faltan': [métricas básicas que siguen sin salir], 'asteriscos': n}"""
    nombre, hoy = carpeta.name.removesuffix(SUFIJO).strip(), hoy or dt.date.today()
    ruta = next(iter(carpeta.glob("*_datos.csv")), None)
    filas = cab = anios0 = None
    if ruta:
        filas, cab, anios0 = leer_csv(ruta)
        por = {f[0].strip(): f for f in filas[1:] if f}
        nec = [V, EB, NI, BPA, TAX, GF, DA, CX, CAJA]
        hueco = [m for m in nec if m not in por or not (por[m][len(anios0)] or "").strip()]
        if not all((por.get(m) or [""] * 99)[len(anios0)].strip() for m in (DLP, )) and not (por.get(DT) or [""] * 99)[len(anios0)].strip():
            hueco.append(DT)
        if not hueco and not comparar:
            log(f"{nombre}: el CSV ya está completo"); return {"escrito": False, "faltan": [], "asteriscos": 0}
    pdfs, infs = anuales(carpeta, nombre), {}
    if ruta:
        pdfs = {y: p for y, p in pdfs.items() if min(anios0) <= y <= max(anios0) + 1}
    for y in sorted(pdfs)[-6:]:
        log(f"{nombre} {y}: leyendo {pdfs[y].name}…")
        try:
            r = informe(pdfs[y], y, log)
        except Exception as e:
            log(f"  no se ha podido leer ({e})"); r = None
        if r:
            infs[y] = r
    if infs and web and not ruta and toca(infs[max(infs)]["cierre"], max(pdfs), hoy):
        y = max(pdfs) + 1
        log(f"{nombre}: el informe de {y} ya debería estar publicado; lo busco en la web de la empresa")
        b = buscar_informe([w for i in infs.values() for w in i["webs"]], y, log=log)
        if b:
            tmp = carpeta / f"{nombre}_AR_{y}.pdf"
            tmp.write_bytes(b[0])
            try:
                r = informe(tmp, y, log)
            except Exception as e:
                log(f"  no se ha podido leer ({e})"); r = None
            if not r or not all(m in r["v"] for m in NUCLEO[:3]) or simular:
                tmp.unlink()
            if r and all(m in r["v"] for m in NUCLEO[:3]):
                infs[y] = r; log(f"  Encontrado: {b[1]}")
                fu = next(iter(carpeta.glob("*_fuentes.md")), None)
                if fu and not simular:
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


def rellenar(ruta, filas, cab, anios, t, orig, ast, carpeta, simular, log):
    """Solo celdas vacías, y solo en los años en que las ventas y el beneficio del PDF coinciden con los oficiales."""
    por = {f[0].strip(): f for f in filas[1:] if f}
    of = lambda m, a: num_csv(por[m][1 + anios.index(a)]) if m in por else None
    vale = [a for a in anios if all(of(m, a) is not None and a in t.get(m, {}) and abs(of(m, a) - t[m][a]) <= max(0.6, 0.005 * abs(of(m, a))) for m in (V, NI))]
    puestos = {}
    for m in [x for x in ORDEN if x in orig]:
        for a in vale:
            if a in t.get(m, {}) and of(m, a) is None:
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


def main():
    ap = argparse.ArgumentParser(description="Completa desde los PDF las cifras que faltan en el CSV de una empresa.")
    ap.add_argument("empresa"); ap.add_argument("--carpeta", type=Path, default=CARPETA_BASE)
    ap.add_argument("--simular", action="store_true"); ap.add_argument("--sin-web", action="store_true"); ap.add_argument("--comparar", action="store_true")
    a = ap.parse_args()
    c = a.carpeta / (a.empresa + SUFIJO)
    if not c.is_dir():
        sys.exit(f"No existe {c}")
    r = completar(c, a.simular, not a.sin_web, a.comparar)
    print("Resultado:", r)


if __name__ == "__main__":
    main()
