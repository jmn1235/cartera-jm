"""Regenera test/fixtures/extracto_iol.xlsx (el artefacto no admite publicar .xlsx)."""
import pathlib, datetime
from openpyxl import Workbook
R = pathlib.Path(__file__).resolve().parent
wb = Workbook(); ws = wb.active; ws.title = "Movimientos"
ws.append(["Movimientos de la cuenta comitente - IOL"])
ws.append(["Fecha Concertación", "Fecha Liquidación", "Tipo de Operación", "Símbolo", "Cantidad", "Precio", "Importe", "Comisión", "Moneda"])
rows = [
    ("01/10/2026", "02/10/2026", "Compra", "NVDA", 10, 15600, 156000, 0, "Pesos"),          # lista
    ("20/09/2026", "22/09/2026", "Compra", "KO", 5, 30000, 150000, 0, "Pesos"),            # falta el MEP de la fecha
    ("06/10/2026", "07/10/2026", "Venta", "NVDA", 500, 16000, 8000000, 0, "Pesos"),        # tenencia insuficiente
    ("07/10/2026", "07/10/2026", "Dividendo", "SPY", None, None, 1500, 0, "Pesos"),         # lista
    ("08/10/2026", "09/10/2026", "Compra", "GGAL", 10, 6100, 61000, 0, "Pesos"),           # lista
    ("08/10/2026", "09/10/2026", "Caución colocadora", "", None, None, 50000, 0, "Pesos"),  # ignorada
]
for r in rows: ws.append(list(r))
out = R / "fixtures" / "extracto_iol.xlsx"; wb.save(out); print("ok", out)
