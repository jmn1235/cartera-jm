#!/usr/bin/env python3
"""Completa la configuración con los datos de Firebase.

    python3 configure.py firebase_config.txt --owner tu@gmail.com --analyst analista@tudominio.com

firebase_config.txt: el bloque que muestra la consola de Firebase (const firebaseConfig = {...}), tal cual.
Escribe web/config.js y firebase/firestore.rules. No toca contraseñas ni la clave de Anthropic."""
import argparse, json, pathlib, re, sys
R = pathlib.Path(__file__).parent
KEYS = ["apiKey", "authDomain", "projectId", "storageBucket", "messagingSenderId", "appId", "measurementId"]

def parse_config(text):
    out = {}
    for k in KEYS:
        m = re.search(r'["\']?' + k + r'["\']?\s*:\s*["\']([^"\']+)["\']', text)
        if m: out[k] = m.group(1)
    for k in ["apiKey", "authDomain", "projectId", "appId"]:
        if k not in out: sys.exit(f"Falta {k} en la configuración de Firebase")
    if not re.fullmatch(r"AIza[0-9A-Za-z_\-]{30,}", out["apiKey"]): sys.exit("apiKey no tiene el formato de Firebase (AIza…)")
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("config"); ap.add_argument("--owner", required=True); ap.add_argument("--analyst", required=True)
    a = ap.parse_args()
    email = re.compile(r"[^@\s\"]+@[^@\s\"]+\.[^@\s\"]+")
    for e in (a.owner, a.analyst):
        if not email.fullmatch(e): sys.exit(f"Correo inválido: {e}")
    if a.owner.lower() == a.analyst.lower(): sys.exit("El analista tiene que tener un correo distinto al tuyo")
    cfg = parse_config(pathlib.Path(a.config).read_text())
    p = R / "web" / "config.js"; s = p.read_text()
    block = "firebase: " + json.dumps({k: cfg.get(k, "") for k in KEYS if k in cfg or k != "measurementId"}, indent=4).replace("\n}", "\n  }").replace('\n    "', '\n    ').replace('": ', ': ')
    s = re.sub(r"firebase:\s*\{[^}]*\}", lambda m: block, s, count=1)
    s = re.sub(r'ownerEmail:\s*"[^"]*"', f'ownerEmail: "{a.owner.lower()}"', s, count=1)
    p.write_text(s)
    p = R / "firebase" / "firestore.rules"; s = p.read_text()
    s = re.sub(r'(function isOwner\(\)[^\n]*?email == ")[^"]*"', lambda m: m.group(1) + a.owner.lower() + '"', s)
    s = re.sub(r'(function isAnalyst\(\)[^\n]*?email == ")[^"]*"', lambda m: m.group(1) + a.analyst.lower() + '"', s)
    p.write_text(s)
    print("ok: web/config.js y firebase/firestore.rules para el proyecto", cfg["projectId"])

if __name__ == "__main__":
    main()
