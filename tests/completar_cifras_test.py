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
LIB = {f"Uno_AR_{y}.pdf": [otro, res(y, A[y], A[y - 1]), bal(y, A[y], A[y - 1]), flu(y, A[y], A[y - 1]), f"Weighted average number of shares {round(A[y]['ni'] * 1e5 / A[y]['bp']):,} www.uno.co.uk"] for y in (2023, 2024, 2025)}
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
assert c.cortar("Taxation   8(3,245)   (3,317)") [:2] == ("Taxation", ["8", "(3,245)", "(3,317)"]) and c.unidad("£’000") == ("GBP", 1e-3) and c.unidad("€ million")[1] == 1 and abs(c.valor("11.2p", True) - .112) < 1e-9 and c.valor("-") == 0
# estilos reales de otros informes (extractos): porcentajes intercalados y resultado global, cuadros en paralelo, menú lateral, tres años con símbolos sueltos
def filas(*r): return "\n".join("".join(str(x).ljust(w) for x, w in zip(z, (44, 9, 14, 14, 6, 48, 14, 14))) for z in r)
SOL = """CONSOLIDATED INCOME STATEMENT
(amounts in thousands of Euro)
                              Notes   12.31.2024   %   12.31.2023   %
Revenues   1,644,608   102.1%   1,529,569   102.9%
Depreciation/amortisation   5   156,478   9.7%   144,765   9.7%
Operating result   237,177   14.7%   227,125   15.3%
Financial expense   (28,966)   -1.8%   (22,320)   -1.5%
Profit (Loss) before income taxes   215,743   13.4%   210,609   14.2%
Income taxes   7   60,787   3.8%   57,905   3.9%
Net result from business activities   154,957   9.6%   152,704   10.3%
(Profit)/Loss pertaining to minority interests   (7,259)   -0.5%   (6,972)   -0.5%
Net Profit/(Loss)   147,698   9.2%   145,733   9.8%
Earnings per share   1.628   1.607
CONSOLIDATED STATEMENT OF COMPREHENSIVE INCOME
   12.31.2024   12.31.2023
Profit/(Loss) for the year (A)   154,957   152,704
Tax effect   151   180
- shareholders of the parent company   145,083   141,037
- minority interest   7,259   6,057"""
t = c.Tabla(SOL, 2024); r = c.leer("res", t)
assert r.get("cierra") and r[c.NI][0] == 147698 and r[c.TAX][:2] == (60787, 57905) and r[c.V][0] == 1644608 and r[c.EB][0] == 237177 and c.unidad(SOL) == ("EUR", 1e-3), r
MIPS = filas(("Market overview", "", "", ""), ("", "Note", "2024", "2023", "", "SEKm", "2024", "2023"), ("Net sales", "2", "483", "357", "", "Profit for the year", "141", "64"), ("Operating profit/loss", "4, 5", "174", "70"),
    ("Financial income", "", "10", "15", "", "Other comprehensive income for the year", "0", "4"), ("Financial expenses", "", "–2", "–2", "", "Comprehensive income for the year", "141", "68"), ("Profit/loss before tax", "", "183", "84"), ("Tax", "9", "–42", "–20"), ("Profit for the year", "", "141", "64"), ("Earnings per share diluted, SEK", "10", "5.32", "2.42"))
r = c.leer("res", c.Tabla(MIPS, 2024)); assert r.get("cierra") and r[c.NI][0] == 141 and r[c.TAX][0] == 42 and r[c.V][0] == 483 and r[c.BPA][0] == 5.32 and c.unidad(MIPS) == ("SEK", 1), r
VID = filas(("Consolidated Balance Sheet",), ("ASSETS", "", "2024", "2023", "(*)", "LIABILITIES AND EQUITY", "2024", "2023(*)"), ("Goodwill", "", "258,675", "275,114", "", "Retained earnings", "1,336,128", "1,244,478"), ("", "", "", "", "", "Equity attributed to equity holders of the Parent", "1,309,830", "1,224,332"),
    ("Investments", "", "6,546", "—", "", "Loans and borrowings", "300,624", "414,277"), ("Cash and cash equivalents", "", "100,094", "81,506", "", "Loans and borrowings", "92,688", "184,771"), ("Total assets", "", "2,308,172", "2,508,927", "", "Total liabilities", "998,342", "1,284,595"))
r = c.leer("bal", c.Tabla(VID, 2024)); assert r.get("cierra") and r[c.FC][0] == 258675 and r[c.CAJA][:2] == (100094, 81506) and r[c.DLP][0] == 393312, r
PYG = """Profit and Loss Account   2024   2023(*)
Revenues   1,588,267   1,427,473
Amortisation and depreciation   (117,720)   (87,210)
Profit loss from operating activities   331,008   267,508
Finance costs   (42,551)   (12,949)
Profit before income tax from continuing operations   303,218   268,649
Income tax expense   (64,968)   (54,813)
Profit for the year from continuing operations   238,250   213,836
Profit for the year from discontinued operations   60,065   19,559
Profit for the year   298,315   233,395"""
r = c.leer("res", c.Tabla(PYG, 2024)); assert r[c.NI][0] == 298315 and r[c.EB][0] == 331008 and c.unidad("(euros thousands)") == ("EUR", 1e-3), r
AAPL = """CONSOLIDATED STATEMENTS OF OPERATIONS
(In millions, except number of shares, which are reflected in thousands, and per-share amounts)
   2025   2024   2023
   Total net sales   416,161   391,035   383,285
Operating income   133,050   123,216   114,301
Income before provision for income taxes   132,729   123,485   113,736
Provision for income taxes   20,719   29,749   16,741
Net income   $   112,010   $   93,736   $   96,995
   Diluted   $   7.46   $   6.08   $   6.13"""
r = c.leer("res", c.Tabla(AAPL, 2025)); assert r.get("cierra") and r[c.NI][:2] == (112010, 93736) and r[c.BPA][0] == 7.46 and c.unidad(AAPL) == ("USD", 1), r
assert "cierra" not in c.leer("res", c.Tabla(SOL.replace("60,787", "50,787"), 2024))      # si no cuadra, no se usa
esp = lambda z: __import__("re").sub(r"\{(\d+)\}", lambda m: " " * int(m.group(1)), z)
TG = esp(""" (In thousands of Euro){34}Notes{40}Year ended 31 December
{85}2024{10}of which from{23}2023{9}of which from
 Revenues{48}5.2{22}899,043{24}40{17}806,288{24}42
 Total revenues{67}901,288{43}808,091
 Cost of services{40}5.4{20}(239,054){19}(2,703){15}(213,569){19}(2,655)
 Net operating income{62}118,990{43}97,383
 Financial expenses{38}5.11{22}(17,195){20}(195){15}(20,897){21}(137)
 Net financial expenses{62}3,494{44}2,500
 Profit before tax{64}122,962{43}100,400
 Income taxes{44}5.13{21}(33,846){41}(23,232)
 of which non-recurring income taxes{53}—{45}(976)
 Profit/(loss) for the period{56}89,115{43}77,168
 (Profit) Loss attributable to non-{48}(2,075){43}(3,528)
 controlling interests
 Profit (loss) attributable to owners of{44}87,041{43}73,640
 the parent""")
r = c.leer("res", c.Tabla(TG, 2024)); assert r.get("cierra") and r[c.NI][:2] == (87041, 73640) and r[c.TAX][0] == 33846 and r[c.V][0] == 901288, r
NE = esp("""{15}(in thousands of euros){138}Notes{22}2023{22}2024
{15}Sale of services{172}738,123{17}805,971
{15}REVENUES{179}741,175{17}810,353
{15}External expenses{146}Note 16{15}(248,581){15}(287,110)
{15}OPERATING PROFIT{167}75,857{19}77,920
{15}– as percentage of revenue{168}10.2%{25}9.6%
{15}PRETAX PROFIT{173}80,765{19}88,110
{15}Tax on earnings{142}Notes 20/21{17}(22,183){17}(24,882)
{15}PROFIT FOR THE PERIOD{158}58,582{19}63,228
{21}• Profit attributable to parent company shareholders (Group share){88}49,410{20}52,556
{21}• Profit attributable to minority equity investments(minority interests){84}9,172{20}10,672
{15}Diluted earnings per share - Group share (in euros){123}2.03{24}2.16""")
r = c.leer("res", c.Tabla(NE, 2024)); assert r[c.NI][:2] == (52556, 49410) and r[c.V][0] == 810353 and r[c.BPA][0] == 2.16, r   # años de menor a mayor
MF = esp("""SEKm{110}Note{18}2023{18}2022
Operating activities
Profit/loss before tax{114}84{21}223
Cash flow from operating activities before{111}4{21}186
changes in working capital
Cash flow from operating activities{92}11{21}236
Investing activities
Acquisition of intangible assets{98}–7{22}–15
Acquisition of property, plant and equipment{75}–2{23}–6
Investments in associated companies{62}13{21}–80{25}–
Cash flow from investing activities{90}–89{21}–22
Financing activities
Dividend paid{123}–144{21}–131
Cash flow from financing activities{89}–42{20}–136
Cash and cash equivalents at the beginning of the year{32}17{21}532{20}450
Exchange rate difference, cash and cash equivalents{63}–4{25}4
Cash and cash equivalents at end of the year{48}17{20}408{21}532""")
r = c.leer("flu", c.Tabla(MF, 2023)); assert r.get("cierra") and r[c.FCO][0] == 11 and r[c.CX][:2] == (9, 21) and r[c.DIV][0] == 144, r
SF = esp("""{146}Notes{10}12.31.2024{10}12.31.2023
CASH FLOW GENERATED BY OPERATING ACTIVITIES
Profit for the year{138}147,698{16}145,733
Depreciation/amortisation{128}5{16}156,478{16}144,765
Cash flow generated by operating activities{89}297,490{16}270,061
CASH FLOWS GENERATED BY INVESTMENT ACTIVITIES
Acquisition of tangible fixed assets{111}8{13}(202,329){13}(164,383)
Increases in intangible assets{121}(17,896){16}(25,371)
Total{160}(266,366){13}(246,697)
CASH FLOWS GENERATED BY FINANCING ACTIVITIES
Dividends paid{149}20{16}(37,776){16}(33,548)
Total{165}(7,883){18}52,421
Effect of exchange rate fluctuations{107}20{20}1,714{18}(1,131)
CASH IN HAND AND AT BANK AT BEGINNING OF YEAR{60}18{15}202,437{16}127,782
CASH IN HAND AND AT BANK AT END OF YEAR{77}18{15}227,392{16}202,436""")
r = c.leer("flu", c.Tabla(SF, 2024)); assert r.get("cierra") and r[c.FCO][0] == 297490 and r["fin"][0] == 227392 and r[c.CX][0] == 220225 and r[c.DIV][0] == 37776, r
IN = esp("""{33}Assets{44}Note{14}2023{12}2022
{7}Goodwill{70}8{16}996,374{10}946,067
{7}Cash and cash equivalents{50}10, 17{14}595,741{10}933,039
Total assets{87}4,722,590{8}4,535,417
{32}Equity and liabilities{47}Note{15}2023{10}2022
{11}Total equity attributable to the owners of the parent{53}1,117,507{9}987,015
{11}Non-controlling interests{67}19{17}18,461{10}17,566
{4}Equity{107}1,135,968{7}1,004,581
{11}Non-current bank borrowings and debentures{48}10, 21{13}479,063{9}700,431
{7}Non-current liabilities{87}1,296,231{7}1,343,330
{11}Current bank borrowings and debentures{52}10, 21{13}223,528{9}275,206
{4}Liabilities{102}3,586,622{7}3,530,836
 Total equity and liabilities{88}4,722,590{7}4,535,417""")
r = c.leer("bal", c.Tabla(IN, 2023)); assert r.get("cierra") and r["dom"][0] == 1117507 and r[c.DLP][0] == 479063 and r[c.DCP][0] == 223528 and r[c.CAJA][0] == 595741, r
t = c.Tabla("At 31 December 2024 and 2025 (euros thousands)\n   2025   2024\nTotal assets   2,314   2,308\nGoodwill   258,8   258,7", 2025); assert t.buscar("total assets")[0][3] == 2314   # manda la cabecera, no el título
assert c.cortar("Net Cash Flows from Operating Activities   5,924   (7, 260)")[1] == ["5,924", "(7,260)"]
BO = esp("""(Dollars in millions, except per share data)
Years ended December 31,{79}2023{14}2022{14}2021
Total revenues{86}77,794{12}66,608{12}62,286
Loss from operations{83}(773){11}(3,519){10}(2,870)
Interest and debt expense{76}(2,459){11}(2,561){10}(2,714)
Loss before income taxes{77}(2,005){11}(5,022){10}(5,033)
Income tax (expense)/benefit{75}(237){14}(31){14}743
Net loss{93}(2,242){11}(5,053){10}(4,290)
Less: net loss attributable to noncontrolling interest{50}(20){13}(118){14}(88)
Net loss attributable to Boeing Shareholders{55}($2,222){10}($4,935){10}($4,202)
Diluted loss per share{79}($3.67){11}($8.30){10}($7.15)""")
r = c.leer("res", c.Tabla(BO, 2023)); assert r[c.NI][:2] == (-2222, -4935) and r[c.TAX][0] == 237 and r[c.BPA][0] == -3.67, r
AZ = esp("""{103}2022{18}2023{17}2024
{5}Total net sales{85}513,983{14}574,785{15}637,959
Operating income{90}12,248{16}36,852{15}68,593
Income (loss) before income taxes{74}(5,936){14}37,557{15}68,614
Benefit (provision) for income taxes{72}3,217{15}(7,120){15}(9,265)
Equity-method investment activity, net of tax{67}(3){17}(12){16}(101)
Net income (loss){79}${10}(2,722){4}${9}30,425{5}${9}59,248
Diluted earnings per share{70}${11}(0.27){4}${12}2.90{4}${12}5.53
Weighted-average shares used in computation of earnings per share:
{5}Diluted{94}10,189{16}10,492{15}10,721""")
r = c.leer("res", c.Tabla(AZ, 2024)); assert r[c.NI][:2] == (59248, 30425) and r[c.BPA][0] == 5.53 and r[c.TAX][0] == 9265, r
PE = esp("""{97}2024{18}2023{18}2022
{5}Total revenue{81}681,263{15}710,004{15}695,208
Operating income{83}174,253{15}150,446{15}129,637
PRETAX INCOME{86}201,440{15}192,121{15}134,269
Provision for income taxes{74}53,850{17}44,469{16}38,402
NET INCOME{80}${8}147,590{7}${7}147,652{7}${9}95,867
NET INCOME PER SHARE - DILUTED:{59}${12}2.19{6}${11}2.18{6}${12}1.39
WEIGHTED AVERAGE SHARES OUTSTANDING:
   Diluted{90}67,242{17}67,826{16}69,031""")
r = c.leer("res", c.Tabla(PE, 2024)); assert r[c.BPA][0] == 2.19 and r[c.NI][0] == 147590, r
MC = esp("""In millions, except per share data{81}December 31, 2024{18}2023
Cash and equivalents{100}${10}1,085{5}${6}4,579
Goodwill{123}3,145{12}3,040
Total assets{108}${8}55,182{6}${5}56,147
Short-term borrowings and current maturities of long-term debt{58}${14}—{5}${6}2,192
Lease liability{118}636{15}688
{11}Total current liabilities{95}3,861{12}6,859
Long-term debt{115}38,424{12}37,153
Long-term lease liability{104}12,888{12}13,058
{11}Total shareholders’ equity (deficit){83}(3,797){10}(4,707)
Total liabilities and shareholders’ equity (deficit){68}${8}55,182{6}${5}56,147""")
r = c.leer("bal", c.Tabla(MC, 2024)); assert r.get("cierra") and r[c.DLP][:2] == (38424, 37153) and r["pn"][0] == -3797 and r[c.CAJA][0] == 1085 and r[c.ARR][0] == 13524, r
assert c.cortar("Cash and cash equivalents at end of period17,336  28,618")[1] == ["17,336", "28,618"]
# cuentas en unidades, sin decir la unidad: se deduce del nº de acciones; si nada casa, no se escribe
uni = lambda z: c.re.sub(r"(?<![\d.,])(\(?)(\d{1,3}(?:,\d{3})*)(\)?)(?=\s|$)", lambda m: m.group() if m.group(2) in ("2022", "2023", "2024", "2025", "30") or "," not in m.group(2) else m.group(1) + m.group(2) + ",000" + m.group(3), z.replace("£’000", "£"))
LIB = {k: [v[0], uni(v[1]), v[2], v[3], v[4]] for k, v in LIB.items()}; (d / "Uno_datos.csv").unlink()
r = c.completar(d, hoy=hoy, log=mudo); F = {f[0]: f for f in c.leer_csv(d / "Uno_datos.csv")[0]}; assert F[c.V][4] == "80,00" and F[c.EB][4] == "14,00", F[c.V]
LIB = {k: v[:4] + ["Weighted average number of shares 12,345,678"] for k, v in LIB.items()}; (d / "Uno_datos.csv").unlink()
r = c.completar(d, hoy=hoy, log=mudo); assert not r["escrito"] and r["faltan"] and not (d / "Uno_datos.csv").exists(), r
print("completar_cifras ok")
# repaso de todas las empresas: lo ya mirado no se relee, un cambio sí, y una carpeta rara no lo para
with tempfile.TemporaryDirectory() as t:
    b = pathlib.Path(t); mem, vistos = b / "m" / "repaso.json", []
    for n in ("A", "B", "C"): (b / (n + c.SUFIJO)).mkdir(); (b / (n + c.SUFIJO) / f"{n}_AR_2025.pdf").write_text("x")
    def uno(p):
        vistos.append(p.name[0])
        if p.name[0] == "C": raise ValueError("raro")
        return {"escrito": p.name[0] == "A"}
    assert c.repasar(b, mem, uno=uno, log=mudo) == ["A" + c.SUFIJO] and vistos == ["A", "B", "C"]
    vistos.clear(); c.repasar(b, mem, uno=uno, log=mudo); assert vistos == ["C"]
    (b / ("B" + c.SUFIJO) / "B_AR_2026.pdf").write_text("y"); vistos.clear(); c.repasar(b, mem, uno=uno, log=mudo); assert vistos == ["B", "C"]
print("repaso ok")
# completar un CSV oficial: nada de ceros deducidos, otra definición ni saltos absurdos
f = c.de_fiar; vt = {2023: 100, 2024: 110, 2025: 120}
assert f(c.DLP, {2023: None, 2024: None}, {2023: 0, 2024: 0}, vt, "x") and f(c.DLP, {2023: None}, {2023: 9}, vt, "PDF, «Other financial liabilities»")
assert f(c.CX, {2023: 1, 2024: 1, 2025: None}, {2025: 90}, vt, "x") and f(c.DA, {2023: 9, 2024: None}, {2023: 15, 2024: 16}, vt, "x")
assert f(c.CX, {2023: 5, 2024: 6, 2025: None}, {2024: 6.1, 2025: 7}, vt, "x") is None and f(c.REC, {2023: None}, {2023: 0}, vt, "x") is None
t = c.Tabla.__new__(c.Tabla); t.txt = ""; t.filas = [("operating", e, e, a, b, a, b, str(a), e) for e, a, b in (("Depreciation and amortization", 77, 60), ("Amortization of intangible assets", 16, 15), ("Amortization of deferred contract acquisition costs", 170, 120))]
assert c.leer("flu", t)[c.DA][:2] == (93, 75), c.leer("flu", t)
with tempfile.TemporaryDirectory() as t:
    b = pathlib.Path(t) / ("K" + c.SUFIJO); b.mkdir()
    for n in ("Anual report 2024.pdf", "K_AR_2023.pdf", "Annual report 2023.pdf", "Q3 2024 annual results.pdf", "folleto 2022.pdf"): (b / n).write_text("x")
    assert {y: p.name for y, p in c.anuales(b, "K").items()} == {2023: "K_AR_2023.pdf", 2024: "Anual report 2024.pdf"}
print("de_fiar ok")
# lo retirado a mano no vuelve, y ningún cero suelto de deuda entra en un CSV que ya existe
with tempfile.TemporaryDirectory() as t:
    b = pathlib.Path(t) / ("K" + c.SUFIJO); b.mkdir(); (b.parent / "_herramientas").mkdir()
    (b.parent / "_herramientas" / "no_completar.json").write_text('{"K": ["%s"]}' % c.FCO, encoding="utf-8")
    fs = [["Concepto", "2025", "2024", "Fuente"], [c.V, "120", "110", ""], [c.NI, "12", "11", ""]]; visto = []
    g, c.guardar = c.guardar, lambda ruta, filas, *a: visto.extend(filas)
    try: c.rellenar(None, fs, fs[0], [2025, 2024], {c.V: {2025: 120, 2024: 110}, c.NI: {2025: 12, 2024: 11}, c.FCO: {2025: 9, 2024: 8}, c.DLP: {2025: 0, 2024: 7}, c.PN: {2025: 50, 2024: 45}}, {m: "PDF" for m in (c.FCO, c.DLP, c.PN)}, {}, b, True, lambda *a: None)
    finally: c.guardar = g
    d = {f[0]: f[1:3] for f in visto}
    assert c.FCO not in d and d[c.DLP][0] == "" and d[c.DLP][1] and all(d[c.PN]), d
print("no_completar ok")
