"""completar_cifras: crea el CSV desde los PDF de una empresa sin datos oficiales y rellena huecos sin tocar lo oficial. Cuentas inventadas con el estilo de un informe del Reino Unido."""
import sys, pathlib, tempfile, datetime as dt
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "herramientas"))
import completar_cifras as c

def res(y, a, b, ini="Note"):
    f = lambda x: f"({abs(x):,})" if x < 0 else (f"{x:,}" if x else "-")
    L = lambda e, k, n="": f"  {e}   {n}{'' if n and a[k] < 0 else '   ' if n else ''}{f(a[k])}   {f(b[k])}"
    return "\n".join(["Statement of Comprehensive Income", f"For the year ended 30 June {y}", f"   {y}   {y-1}", "   Note   £’000   £’000", L("Revenue", "v", "4"), L("Cost of sales", "cs"),
        "  Profit before interest, tax, depreciation, amortisation,", f"  share-based payment charge and exceptional costs   {f(a['eb']+900)}   {f(b['eb']+800)}", L("Share-based payment charge", "sb"), L("Depreciation and amortisation", "da"),
        L("Operating proﬁt", "eb", "5"), L("Finance income", "fi", "7"), L("Finance expense", "ge", "7"), L("Profit before taxation", "bai"), L("Taxation", "tax", "8"), L("Total comprehensive profit for the financial year", "ni"),
        f"  Earnings per share   Note   {y}   {y-1}", f"  Basic earnings per share   9   {a['bp']+.1:.1f}p   {b['bp']+.1:.1f}p", f"  Diluted earnings per share   9   {a['bp']:.1f}p   {b['bp']:.1f}p", f"  Adjusted basic earnings per share   9   99.9p   98.9p"])
def bal(y, a, b):
    f = lambda x: f"({abs(x):,})" if x < 0 else (f"{x:,}" if x else "-")
    R = [("Non-current assets",), ("Intangible asset   10", "it"), ("Current assets",), ("Trade and other receivables   13", "cl"), ("Cash and cash equivalent", "ca"), ("Total assets", "at"), ("Equity and liabilities",), ("Equity",), ("Share capital   18", "cs2"), ("Retained earnings", "re"), ("", "pn"),
         ("Liabilities",), ("Non-current liabilities",), ("Lease liabilities   15", "l1"), ("Current liabilities",), ("Trade and other payables   14", "pr"), ("Lease liabilities   15", "l2"), ("Total liabilities", "pas"), ("Total equity and liabilities", "at")]
    return "\n".join(["Statement of Financial Position", f"As at 30 June {y}", f"   Note   {y}   {y-1}", "   £’000   £’000"] + [r[0] if len(r) == 1 else f"  {r[0]}   {f(a[r[1]])}   {f(b[r[1]])}" for r in R])
def flu(y, a, b):
    f = lambda x: f"({abs(x):,})" if x < 0 else (f"{x:,}" if x else "-")
    R = [("Cash flows from operating activities",), ("Profit before taxation", "bai"), ("Depreciation", "d"), ("Amortisation", "am"), ("Share-based payment charge", "sb+"), ("Net cash flows from operating activities", "fco"), ("Cash flows from investing activities",), ("Interest received", "fi"),
         ("Payments to acquire tangible assets", "c1"), ("Proceeds from sale of tangible assets", "z"), ("Payments to acquire intangible assets", "c2"), ("Net cash flows from investing activities", "cfi"), ("Cash flows from financing activities",), ("Dividends paid", "dv"), ("Purchase of own shares", "rc"),
         ("Net cash flows from financing activities", "cff"), ("Cash and cash equivalents at beginning of period", "ini"), ("Cash and cash equivalents at end of period", "ca")]
    return "\n".join(["Statement of Cash Flows", f"For the year ended 30 June {y}", f"   {y}   {y-1}", "   £’000   £’000"] + [r[0] if len(r) == 1 else f"  {r[0]}   {f(a[r[1]])}   {f(b[r[1]])}" for r in R])
def cuentas(v, eb, ini):
    k = dict(v=v, cs=-v // 2, eb=eb, sb=-80, da=-(900 + v % 7), fi=300, ge=-20, z=0); k["bai"] = eb + 280; k["tax"] = -(k["bai"] // 4); k["ni"] = k["bai"] + k["tax"]; k["bp"] = round(k["ni"] / 1000, 1)
    k.update({"d": 20, "am": -k["da"] - 20, "sb+": 80, "fco": k["ni"] + 1000, "c1": -30, "c2": -1200, "cfi": 300 - 1230, "dv": -4000, "rc": -500, "cff": -4500, "ini": ini}); k["ca"] = ini + k["fco"] + k["cfi"] + k["cff"]
    k.update(it=2000, cl=30000, cs2=100, l1=20, l2=120, pr=40000 - 5000); k["at"] = 32000 + k["ca"]; k["pas"] = 35140; k["pn"] = k["at"] - k["pas"]; k["re"] = k["pn"] - 100
    return k
A, ini = {}, 20000
for y, v, eb in ((2022, 50000, 9000), (2023, 60000, 10000), (2024, 70000, 12000), (2025, 80000, 14000)):
    A[y] = cuentas(v, eb, ini); ini = A[y]["ca"]
otro = "The audit report and other narrative pages of the report. " * 120
LIB = {f"Uno_AR_{y}.pdf": [otro, res(y, A[y], A[y - 1]), bal(y, A[y], A[y - 1]), flu(y, A[y], A[y - 1]), "Weighted average number of shares 100,000,000 www.uno.co.uk"] for y in (2023, 2024, 2025)}
c.paginas = lambda r: ([c.norm(x) for x in LIB[r.name]], lambda i: LIB[r.name][i])
mudo = lambda *a: None
base = pathlib.Path(tempfile.mkdtemp()); d = base / "Uno annual report"; d.mkdir()
for n in LIB: (d / n).write_bytes(b"x")
(d / "Uno_fuentes.md").write_text("# Uno\n\nticker UNO.L\n\n| Año | Tipo | Fecha | Documento |\n|---|---|---|---|\n", encoding="utf-8")
hoy = dt.date(2025, 9, 1)
r = c.completar(d, hoy=hoy, log=mudo); assert r["escrito"] and not r["faltan"], r
filas, cab, an = c.leer_csv(d / "Uno_datos.csv"); assert an == [2022, 2023, 2024, 2025] and "(GBP" in cab[0], cab
F = {f[0]: f for f in filas[1:]}; x = lambda m, y: c.num_csv(F[m][1 + an.index(y)])
for y in an:
    k = A[y]
    for m, z in ((c.V, "v"), (c.EB, "eb"), (c.NI, "ni"), (c.BAI, "bai"), (c.CAJA, "ca"), (c.AT, "at"), (c.PN, "pn"), (c.FCO, "fco")): assert abs(x(m, y) - k[z] / 1000) < .006, (m, y, F[m], k[z])
    assert x(c.GF, y) == .02 and abs(x(c.TAX, y) + k["tax"] / 1000) < .006 and x(c.CX, y) == 1.23 and x(c.ARR, y) == .14 and x(c.DIV, y) == 4 and x(c.REC, y) == .5, y
    assert x(c.DLP, y) == 0 and x(c.FC, y) == 0 and abs(x(c.BPA, y) - k["bp"] / 100) < 1e-6 and abs(x(c.DA, y) + k["da"] / 1000) < .006, (y, F[c.BPA])
assert "*" not in F[c.V][-1] and "*" not in F[c.NI][-1] and "*" not in F[c.CAJA][-1] and "*" not in F[c.CX][-1]
# dos informes que discrepan: el más conservador, con asterisco
v24 = LIB["Uno_AR_2025.pdf"][1]; LIB["Uno_AR_2025.pdf"][1] = v24.replace("70,000", "69,000"); (d / "Uno_datos.csv").unlink(); c.completar(d, hoy=hoy, log=mudo)
filas, cab, an = c.leer_csv(d / "Uno_datos.csv"); f = next(f for f in filas if f[0] == c.V); assert f[3] == "69,00" and "* 2024" in f[-1], f
LIB["Uno_AR_2025.pdf"][1] = v24
# con CSV oficial: solo rellena huecos y jamás cambia lo que hay
def oficial(ventas): 
    (d / "Uno_datos.csv").write_text("\ufeffMétrica (GBP millones salvo indicado);2024;2025;Concepto XBRL\n" + f"Ventas;70;{ventas};Revenue\nBeneficio operativo (EBIT);12;13,5;x\nBeneficio neto;{A[2024]['ni']/1000};{A[2025]['ni']/1000};x\nImpuesto sobre beneficios;;;—\n".replace(".", ","), encoding="utf-8")
oficial(80); assert c.completar(d, hoy=hoy, log=mudo)["escrito"]; F = {f[0]: f for f in c.leer_csv(d / "Uno_datos.csv")[0]}
assert F[c.EB][2] == "13,5" and abs(c.num_csv(F[c.TAX][2]) + A[2025]["tax"] / 1000) < .006 and c.CAJA in F and (d / "Uno_datos.csv.bak").exists()
oficial(95); c.completar(d, hoy=hoy, log=mudo); F = {f[0]: f for f in c.leer_csv(d / "Uno_datos.csv")[0]}; assert F[c.TAX][2] == "" and F[c.TAX][1], F[c.TAX]   # las ventas de 2025 no coinciden: ese año no se toca
# informe que falta: en la web de la empresa, solo su dominio y respetando robots.txt
assert c.toca(6, 2025, dt.date(2026, 12, 29)) and not c.toca(6, 2025, dt.date(2026, 8, 1)) and not c.toca(12, 2025, dt.date(2026, 12, 29)) and c.toca(12, 2025, dt.date(2027, 5, 2))
pag = '<a href="/?d=ajena">x</a><div>16/10/2026</div><div>Annual Report &amp; Accounts 2026</div><div><a href="https://www.uno.co.uk/?d=1"><svg></svg></a></div><div>Notice of AGM 2026</div><a href="/?d=2"></a><div>Annual Report &amp; Accounts 2025</div><a href="/?d=3"></a>'
vis = []
def web(u, robots="User-agent: *\nDisallow: /privado"):
    vis.append(u)
    if u.endswith("robots.txt"): return robots.encode(), "text/plain", u
    if u.endswith("/investors/"): return pag.encode(), "text/html", u
    if "?d=" in u: return b"%PDF-1.7 " + u.encode(), "application/pdf", u
    raise OSError("404")
b = c.buscar_informe(["www.frc.org.uk"] * 9 + ["www.uno.co.uk"] * 2, 2026, web, mudo); assert b[1].endswith("?d=1"), b
assert c.buscar_informe(["www.uno.co.uk"], 2027, web, mudo) is None and all("uno.co.uk" in u for u in vis)
vis.clear(); assert c.buscar_informe(["www.uno.co.uk"], 2026, lambda u: web(u, "User-agent: *\nDisallow: /"), mudo) is None and len(vis) == 1
# formatos
assert c.cortar("Taxation   8(3,245)   (3,317)") == ("Taxation", ["8", "(3,245)", "(3,317)"]) and c.unidad("£’000") == ("GBP", 1e-3) and c.unidad("€ million")[1] == 1 and abs(c.valor("11.2p", True) - .112) < 1e-9 and c.valor("-") == 0
print("completar_cifras ok")
