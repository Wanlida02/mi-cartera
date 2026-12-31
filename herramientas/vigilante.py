#!/usr/bin/env python3
"""
vigilante.py — Atiende en tu PC los encargos «Pasar a valoración» de la app Mi Cartera.

La app deja el encargo en tu Google Drive (mi-cartera-encargos.json). Este programa lo mira cada pocos segundos y, por cada uno:
  1) informes_anuales.py  baja los informes y las cifras a «<Empresa> annual report»
  2) completar_cifras.py  saca de los PDF las cifras que falten y las contrasta entre sí
  3) indice_informes.py --drive  rehace el índice y lo sube a tu Drive
  4) apunta el resultado en mi-cartera-encargos-estado.json, que la app lee para crear la ficha

Cada archivo lo escribe un solo lado (encargos: la app; estado: este programa), así no se pisan.
Solo trabaja con el PC enchufado. Se instala con instalar_vigilante.ps1 (arranca solo al iniciar sesión, sin ventana).

Uso a mano:  python vigilante.py          (se queda vigilando)
             python vigilante.py --una    (atiende lo pendiente y termina)
"""
from __future__ import annotations

import argparse, datetime as dt, json, logging, logging.handlers, os, re, secrets, socket, subprocess, sys, time, unicodedata
import urllib.error, urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import subir_drive as SD

AQUI = Path(__file__).resolve().parent
BASE = AQUI.parent
SUFIJO = " annual report"
F_ENC, F_EST = "mi-cartera-encargos.json", "mi-cartera-encargos-estado.json"
F_IDEAS = "mi-cartera-ideas.json"     # copia en Drive de _herramientas/ideas.json (ideas del agente semanal; nunca van al repositorio)
CADA, LATIDO, CANDADO = 8, 300, 8766
FINAL = {"lista", "error", "confirmar"}
MOTOR = 2          # versión del lector de cifras: al subirla se repiten solos los encargos que quedaron sin cifras
API, UP = "https://www.googleapis.com/drive/v3/files", "https://www.googleapis.com/upload/drive/v3/files"
log = logging.getLogger("vigilante")
ahora = lambda: dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def enchufado() -> bool:
    """True si está conectado a la corriente (o si no se puede saber)."""
    if os.name != "nt":
        return True
    import ctypes

    class E(ctypes.Structure):
        _fields_ = [("ac", ctypes.c_ubyte), ("flag", ctypes.c_ubyte), ("pct", ctypes.c_ubyte), ("res", ctypes.c_ubyte), ("t", ctypes.c_ulong), ("tt", ctypes.c_ulong)]
    e = E()
    return not ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(e)) or e.ac != 0


def despierto(si: bool):
    """Mientras se trabaja, pide a Windows que no suspenda el equipo."""
    if os.name == "nt":
        import ctypes
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000001 if si else 0x80000000)


# ================================================================ Drive
class Drive:
    def __init__(self):
        self.tok, self.exp, self.ids, self.pedido = None, 0, {}, 0

    def token(self) -> str:
        if self.tok and time.time() < self.exp:
            return self.tok
        try:
            rt = json.loads(SD.TOKEN.read_text())["refresh_token"]
            self.tok = SD._post("https://oauth2.googleapis.com/token", {"refresh_token": rt, "client_id": SD.CLIENT_ID,
                                "client_secret": SD._secreto(), "grant_type": "refresh_token"})["access_token"]
        except (SystemExit, FileNotFoundError, KeyError, ValueError) as e:
            # permiso caducado o inexistente: se abre el navegador, como mucho una vez cada 12 h
            if isinstance(e, SystemExit) and not re.search("invalid_grant|invalid_client", str(e)):
                raise RuntimeError(str(e))
            if time.time() - self.pedido < 12 * 3600 and self.pedido:
                raise RuntimeError("falta el permiso de Google")
            self.pedido = time.time()
            log.warning("El permiso de Google no vale; abro el navegador para renovarlo")
            try:
                self.tok = SD._autorizar()
            except SystemExit as e2:
                raise RuntimeError(str(e2))
        self.exp = time.time() + 3000
        return self.tok

    def _api(self, *a, **k):
        try:
            return SD._api(a[0], self.token(), *a[1:], **k)
        except urllib.error.HTTPError as e:
            if e.code == 401:
                self.tok = None
            if e.code == 404:
                self.ids.clear()
            raise

    def buscar(self, nombre):
        q = urllib.parse.quote(f"name='{nombre}' and trashed=false")
        fs = self._api(f"{API}?q={q}&fields=files(id,modifiedTime)&spaces=drive").get("files", [])
        return max(fs, key=lambda f: f["modifiedTime"]) if fs else None

    def leer(self, nombre):
        f = self.buscar(nombre)
        return self._api(f"{API}/{f['id']}?alt=media") if f else None

    def escribir(self, nombre, obj):
        datos = json.dumps(obj, ensure_ascii=False).encode()
        if nombre not in self.ids:
            f = self.buscar(nombre)
            if f:
                self.ids[nombre] = f["id"]
        if nombre in self.ids:
            self._api(f"{UP}/{self.ids[nombre]}?uploadType=media", "PATCH", datos, "application/json")
            return
        b = "----enc" + secrets.token_hex(8)
        cuerpo = (f"--{b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + json.dumps({"name": nombre, "mimeType": "application/json"}) +
                  f"\r\n--{b}\r\nContent-Type: application/json\r\n\r\n").encode() + datos + f"\r\n--{b}--".encode()
        self.ids[nombre] = self._api(f"{UP}?uploadType=multipart&fields=id", "POST", cuerpo, f"multipart/related; boundary={b}")["id"]


# ================================================================ encargos
def palabras(s) -> set:
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()
    vacias = {"inc", "corp", "corporation", "company", "co", "plc", "ltd", "limited", "group", "holdings", "holding", "the", "sa", "ag", "se", "nv", "spa", "ab", "and", "de", "international"}
    return {p for p in re.findall(r"[a-z0-9]+", s) if len(p) > 1 and p not in vacias}


def base_tk(t) -> str:
    return str(t or "").split(".")[0].upper()


def fuente_de(carpeta: Path) -> str:
    f = next(iter(carpeta.glob("*_fuentes.md")), None)
    m = re.search(r"ticker\s+([A-Za-z0-9.\-]+)", f.read_text(encoding="utf-8")) if f else None
    return m.group(1).upper() if m and m.group(1) != "—" else ""


def nombre_carpeta(base: Path, enc: dict, titulo: str) -> str:
    """Nombre corto para la carpeta: la que ya tiene la empresa o una nueva que no choque con la de otra."""
    c = str(enc.get("carpeta") or "")
    if c.endswith(SUFIJO) and not re.search(r'[\\/]', c) and (base / c).is_dir():
        return c[: -len(SUFIJO)]
    sim = enc["simbolo"].upper()
    for p in base.iterdir():
        if p.is_dir() and p.name.endswith(SUFIJO) and fuente_de(p) == sim:
            return p.name[: -len(SUFIJO)]
    limpio = re.sub(r'[\\/:*?"<>|,.()_]+', " ", titulo or enc["tk"])
    n = " ".join(limpio.split()[:3])[:40].strip() or base_tk(sim)
    return f"{n} {base_tk(sim)}" if (base / (n + SUFIJO)).exists() else n


def conservar_fuentes(carpeta: Path, antes: str):
    """informes_anuales.py rehace la tabla de fuentes y olvida el enlace de los PDF que ya estaban: se recuperan las filas de antes."""
    f = next(iter(carpeta.glob("*_fuentes.md")), None)
    if not f or not antes:
        return
    filas = lambda t: {m.group(1): m.group(0) for m in re.finditer(r"^\| (\d{4}) \|.*$", t, re.M)}
    txt = f.read_text(encoding="utf-8"); v, n = filas(antes), filas(txt)
    for a, x in v.items():
        if "](http" in x and "](http" not in n.get(a, ""):
            n[a] = x
    ls = txt.splitlines(); i = next((k for k, x in enumerate(ls) if x.startswith("|---")), None)
    if i is not None and n:
        resto = [x for x in ls[i + 1:] if not re.match(r"\| \d{4} \|", x)]
        f.write_text("\n".join(ls[:i + 1] + [n[a] for a in sorted(n)] + resto) + "\n", encoding="utf-8")


def ejecutar(args: list, minutos: int) -> tuple[int, str]:
    env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8")
    r = subprocess.run([sys.executable, *map(str, args)], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding="utf-8",
                       errors="replace", timeout=minutos * 60, env=env, cwd=AQUI, creationflags=0x08000000 if os.name == "nt" else 0)
    log.info("%s → %s\n%s", " ".join(map(str, args)), r.returncode, r.stdout[-3000:])
    return r.returncode, r.stdout


def motivo(salida: str) -> str:
    ls = [x.strip() for x in salida.strip().splitlines() if x.strip()]
    i = next((k for k, x in enumerate(ls) if x.startswith("Hay varias empresas")), None)
    return "\n".join(ls[i:] if i is not None else ls[-2:])[:900] or "sin detalle"


def identificar(simbolo: str) -> dict:
    """Pregunta a informes_anuales.py qué empresa es, sin descargar nada."""
    cod = ("import sys,json,argparse;sys.path.insert(0,sys.argv[1]);import informes_anuales as I;"
           "e=I.identificar(sys.argv[2],argparse.Namespace(cik=None,elegir=None));print('@@'+json.dumps({'titulo':e.get('titulo'),'ticker':e.get('ticker')}))")
    rc, out = ejecutar(["-c", cod, AQUI, simbolo], 5)
    m = re.search(r"^@@(.*)$", out, re.M)
    if not m:
        raise RuntimeError(motivo(out))
    return json.loads(m.group(1))


def atender(enc: dict, base: Path, avisar) -> dict:
    """Hace un encargo y devuelve su estado final."""
    sim = str(enc.get("simbolo") or enc.get("tk") or "").strip().upper()
    if not re.fullmatch(r"[A-Z0-9][A-Z0-9.\-]{0,14}", sim):
        return {"estado": "error", "msg": f"El símbolo «{sim[:20]}» no es válido"}
    enc = dict(enc, simbolo=sim)
    avisar({"estado": "buscando"})
    e = identificar(sim)
    titulo = e.get("titulo") or ""
    a, b = palabras(enc.get("nombre")), palabras(titulo)
    if not enc.get("confirmado") and a and b and not (a & b) and a != palabras(enc.get("tk")):
        return {"estado": "confirmar", "empresa": titulo, "msg": f"Con «{sim}» sale «{titulo}», y tú pediste «{enc.get('nombre')}»"}
    nombre = nombre_carpeta(base, enc, titulo)
    avisar({"estado": "descargando", "empresa": titulo})
    fu = next(iter((base / (nombre + SUFIJO)).glob("*_fuentes.md")), None); antes = fu.read_text(encoding="utf-8") if fu else ""
    rc, out = ejecutar([AQUI / "informes_anuales.py", sim, "--nombre", nombre, "--carpeta", base], 40)
    carpeta = base / (nombre + SUFIJO)
    conservar_fuentes(carpeta, antes)
    if rc != 0:
        return {"estado": "error", "empresa": titulo, "msg": motivo(out)}
    avisar({"estado": "cifras", "empresa": titulo})
    try:                                # si falla o tarda, se sigue: la app dirá qué falta
        ejecutar([AQUI / "completar_cifras.py", nombre, "--carpeta", base], 15)
    except subprocess.TimeoutExpired:
        log.warning("completar_cifras.py ha tardado demasiado")
    rc, out2 = ejecutar([AQUI / "indice_informes.py", "--carpeta", base, "--drive"], 20)
    if rc != 0:
        return {"estado": "error", "empresa": titulo, "msg": "Informes descargados, pero no se pudo subir el índice: " + motivo(out2)}
    n = sum(1 for p in carpeta.iterdir() if p.suffix.lower() in (".pdf", ".htm", ".xhtml"))
    return {"estado": "lista", "empresa": titulo, "carpeta": carpeta.name, "informes": n, "cifras": any(carpeta.glob("*_datos.csv")), "motor": MOTOR}


def repaso(base: Path) -> None:
    """Cada vez que se actualiza algo se repasa lo que falta en TODAS las empresas (sin tarea programada). Lo ya mirado no se relee."""
    try:
        _, out = ejecutar([AQUI / "completar_cifras.py", "--todas", "--carpeta", base], 90)
        if not re.search(r"^Repaso: 0 ", out, re.M):
            ejecutar([AQUI / "indice_informes.py", "--carpeta", base, "--drive"], 20)
    except subprocess.TimeoutExpired:
        log.warning("el repaso ha tardado demasiado; seguirá la próxima vez")


def vuelta(dr, est: dict, base: Path) -> int:
    """Una pasada: atiende todos los encargos sin estado final. Devuelve cuántos ha hecho."""
    enc = dr.leer(F_ENC) or {}
    hechos = 0
    for x in enc.get("encargos") or []:
        i = str(x.get("id") or "")
        e0 = est["encargos"].get(i, {})
        repetir = e0.get("estado") == "lista" and not e0.get("cifras") and e0.get("motor", 1) < MOTOR
        if not i or e0.get("estado") in FINAL and not repetir:
            continue

        def avisar(o, i=i):
            est["encargos"][i] = dict(o, ts=ahora()); est["latido"] = ahora(); dr.escribir(F_EST, est)
        log.info("Encargo %s: %s (%s)", i, x.get("tk"), x.get("simbolo"))
        despierto(True)
        try:
            r = atender(x, base, avisar)
        except subprocess.TimeoutExpired:
            r = {"estado": "error", "msg": "Ha tardado demasiado y lo he parado"}
        except (urllib.error.URLError, ConnectionError, TimeoutError):
            raise                       # sin red: se reintenta en la siguiente pasada
        except Exception as e:
            log.exception("fallo"); r = {"estado": "error", "msg": str(e)[:900]}
        finally:
            despierto(False)
        avisar(r); hechos += 1
        log.info("Encargo %s → %s", i, r)
    if hechos:
        despierto(True)
        try:
            repaso(base)
        finally:
            despierto(False)
    vivos = {str(x.get("id")) for x in enc.get("encargos") or []}
    est["encargos"] = {k: v for k, v in est["encargos"].items() if k in vivos}
    return hechos


def subir_ideas(dr, vista, ruta: Path = AQUI / "ideas.json"):
    """Si ideas.json ha cambiado en el PC, lo sube a Drive. Devuelve la marca del archivo ya tratado."""
    try:
        marca = ruta.stat().st_mtime_ns
    except FileNotFoundError:
        return vista
    if marca == vista:
        return vista
    try:
        o = json.loads(ruta.read_text(encoding="utf-8-sig"))
        if not isinstance(o, dict) or not isinstance(o.get("ideas"), list):
            raise ValueError("falta la lista «ideas»")
    except ValueError as e:
        log.warning("ideas.json no se entiende (%s); no se sube", e)
        return marca
    dr.escribir(F_IDEAS, o)
    log.info("Ideas del agente subidas a Drive: %s", len(o["ideas"]))
    return marca


def main():
    ap = argparse.ArgumentParser(description="Atiende los encargos «Pasar a valoración» de Mi Cartera.")
    ap.add_argument("--una", action="store_true", help="Atiende lo pendiente y termina")
    ap.add_argument("--carpeta", type=Path, default=BASE)
    ap.add_argument("--repaso", action="store_true", help="Repasa lo que falta en todas las empresas, sube el índice (con correcciones.json) y termina")
    a = ap.parse_args()
    SD.DIR.mkdir(exist_ok=True)
    hs = [logging.handlers.RotatingFileHandler(SD.DIR / "vigilante.log", maxBytes=500_000, backupCount=1, encoding="utf-8")]
    if sys.stdout:
        hs.append(logging.StreamHandler(sys.stdout))
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", handlers=hs)
    if a.repaso:
        ejecutar([AQUI / "completar_cifras.py", "--todas", "--carpeta", a.carpeta], 90)
        sys.exit(ejecutar([AQUI / "indice_informes.py", "--carpeta", a.carpeta, "--drive"], 20)[0])
    s = socket.socket()                 # candado: un solo vigilante a la vez
    try:
        s.bind(("127.0.0.1", CANDADO)); s.listen(1)
    except OSError:
        log.info("Ya hay un vigilante en marcha"); return
    dr, est, ult, fallos, ideas = Drive(), None, 0, 0, None
    log.info("Vigilando %s", a.carpeta)
    while True:
        try:
            if a.una or enchufado():
                if est is None:
                    est = dr.leer(F_EST) or {}
                    est.setdefault("encargos", {})
                ideas = subir_ideas(dr, ideas)
                vuelta(dr, est, a.carpeta)
                if time.time() - ult > LATIDO:
                    est["latido"] = ahora(); dr.escribir(F_EST, est); ult = time.time()
            fallos = 0
        except (Exception, SystemExit) as e:
            fallos += 1
            if fallos in (1, 10) or fallos % 200 == 0:
                log.warning("No he podido mirar Drive (%s): %s", fallos, e)
            if a.una:
                sys.exit(1)
        if a.una:
            return
        time.sleep(min(CADA * (1 + fallos), 120))


if __name__ == "__main__":
    main()
