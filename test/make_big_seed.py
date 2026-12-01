"""Genera una base grande (40 activos, ~1500 operaciones, 2 años de cierres diarios) para medir rendimiento."""
import json, random, datetime, pathlib
random.seed(7)
R = pathlib.Path(__file__).resolve().parent
d0, d1 = datetime.date(2024, 10, 1), datetime.date(2026, 10, 9)
days = [d0 + datetime.timedelta(i) for i in range((d1 - d0).days + 1) if (d0 + datetime.timedelta(i)).weekday() < 5]
seed = {"settings/main": {"brokers": ["IOL", "Balanz"]}, "config/worker": {"triggerId": "trig_TEST", "schedTriggerId": "trig_sched_test"}}
mep = {}; m = 1150.0
for d in days:
    m *= 1 + random.gauss(0.0004, 0.006); mep[d.isoformat()] = round(m, 2)
for y in sorted({d.year for d in days}):
    seed[f"fx/y{y}"] = {"series": {k: {"mep": v, "ccl": round(v * 1.03, 2), "src": "ambito"} for k, v in mep.items() if k.startswith(str(y))}}
lynch = ["Bajo crecimiento", "Estables", "Alto crecimiento", "Cíclicas", "Recuperables", "Activo oculto"]
assets = []
for i in range(36):
    t = f"CED{i:02d}"; assets.append((t, "cedear", "ARS"))
for t in ["GD30D", "GD35D", "AL30D", "PN36D"]: assets.append((t, "bono", "USD_MEP"))
ops = []; seq = 0
for t, ty, ccy in assets:
    a = {"ticker": t, "type": ty, "priceCurrency": ccy, "name": "Activo " + t}
    if ty == "cedear": a.update({"lynch": random.choice(lynch), "block": random.choice(["Acciones-Desarrolladas", "Acciones-EM-Argentina"]), "ratio": random.choice([2, 5, 10, 20])})
    seed["assets/" + t] = a
    p = random.uniform(5000, 30000) if ccy == "ARS" else random.uniform(50, 80)
    series = {}
    for d in days:
        p *= 1 + random.gauss(0.0006, 0.018 if ccy == "ARS" else 0.006); series[d.isoformat()] = {"p": round(p, 2), "src": "IOL"}
    seed["prices/" + t] = {"series": series}
    qty = 0
    for k in range(38):
        d = random.choice(days[:-5]); ds = d.isoformat(); px = series[ds]["p"]; br = random.choice(["IOL", "Balanz"])
        seq += 1
        ops.append({"date": ds, "type": "buy", "assetId": t, "broker": br, "qty": random.randint(1, 20) * (100 if ty == "bono" else 1), "price": px, "currency": ccy, "fees": 0, "seq": seq, **({"fxMep": mep[ds]} if ccy == "ARS" else {})})
ops.sort(key=lambda o: o["date"])
# ventas parciales válidas: se venden unidades de lotes ya comprados (por broker)
hold = {}
out = []
for o in ops:
    key = (o["assetId"], o["broker"]); hold[key] = hold.get(key, 0) + o["qty"]; out.append(o)
    if random.random() < 0.25 and hold[key] > o["qty"]:
        q = max(1, hold[key] // 4); hold[key] -= q
        s = dict(o); s.update({"type": "sell", "qty": q, "price": round(o["price"] * 1.05, 2), "seq": o["seq"] + 100000}); out.append(s)
for i, o in enumerate(out): seed[f"ops/g{i:05d}"] = o
for b in ["SPY", "ACWI", "AGG", "GLD"]:
    p = 400.0; ser = {}
    for d in days: p *= 1 + random.gauss(0.0004, 0.01); ser[d.isoformat()] = {"p": round(p, 2), "src": "stockanalysis"}
    seed["bench/" + b] = {"series": ser}
(R / "fixtures" / "seed_big.json").write_text(json.dumps(seed))
print(len(assets), "activos,", len(out), "operaciones,", len(days), "días")
