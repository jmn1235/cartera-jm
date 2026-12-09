// Etapa 14.1: páginas guardadas (.html y .mhtml) para conciliar e importar. Datos inventados.
const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../src/importer.js");

// Codifica como "quoted-printable" igual que Chrome: bytes UTF-8 > 127 y "=" como =XX, líneas de 76 con "=" al final.
function qp(str) {
  const bytes = Buffer.from(str, "utf8"); let out = "", line = "";
  for (const b of bytes) {
    const tok = b > 126 || b === 61 ? "=" + b.toString(16).toUpperCase().padStart(2, "0") : b === 10 ? "\n" : String.fromCharCode(b);
    if (tok === "\n") { out += line + "\n"; line = ""; continue; }
    if (line.length + tok.length > 75) { out += line + "=\n"; line = ""; }
    line += tok;
  }
  return out + line;
}
function mhtml(html) {
  const B = "----MultipartBoundary--abc123----";
  return [
    "From: <Saved by Blink>", "Snapshot-Content-Location: https://broker.example/cartera", "Subject: Mi cartera", "MIME-Version: 1.0",
    'Content-Type: multipart/related;\n\ttype="text/html";\n\tboundary="' + B + '"', "", "",
    "--" + B, "Content-Type: text/html", "Content-ID: <frame-1@mhtml.blink>", "Content-Transfer-Encoding: quoted-printable", "Content-Location: https://broker.example/cartera", "",
    qp(html), "",
    "--" + B, "Content-Type: text/css", "Content-Transfer-Encoding: quoted-printable", "", ".x{color:red}", "",
    "--" + B + "--", ""
  ].join("\r\n");
}
// Tabla estilo IOL: ticker con descripción en la misma celda, encabezado con colspan, valores en US$.
const IOL = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>td{x:1}</style><script>var a="<tr><td>NO</td></tr>";</script></head><body>
<table><thead><tr><th>Activo</th><th>Alarmas</th><th>Cantidad</th><th>Variaci&oacute;n diaria</th><th>Último precio</th><th>Precio promedio de compra</th><th colspan="2">Rendimiento Porcentaje | Monto</th><th>Valorizado</th></tr></thead>
<tbody><tr><td><a href="#">AAAAD</a> <span>Cedear Empresa Uno S.A....</span></td><td></td><td>1.250</td><td>2,5 %</td><td>US$ 10,210</td><td>US$9,51</td><td>7,4 %</td><td>US$ 875,00</td><td>US$ 12.762,50</td></tr>
<tr><td>BBB1D On Compañía Dos V11/07</td><td></td><td>2500</td><td>-0,2 %</td><td>US$ 104,950</td><td>US$99,87</td><td>5,08 %</td><td>US$ 126,91</td><td>US$ 2.623,75</td></tr></tbody></table>
<table><tr><td>PESOS</td><td></td><td></td><td>Disponible</td><td>$ 23.981,60</td></tr><tr><td>DÓLARES</td><td></td><td></td><td>Disponible</td><td>US$ 7.647,55</td></tr></table>
<table><tr><th>Titulo</th><th>Porcentaje</th></tr><tr><td>DOLAR</td><td>7,662.023</td></tr></table></body></html>`;
// Tabla estilo Balanz: varias tablas con el mismo encabezado, filas "Pesos" y "Totales", un fondo y bonos por 1 nominal.
const BALANZ = `<html><body>
<table><tr><th>Ticker</th><th>Descripción</th><th>Nominales</th><th>Garantías</th><th>Precio</th><th>Fecha</th><th>% de T.</th><th>PPC</th><th>V. Actual</th><th>V. Inicial</th></tr>
<tr><td colspan="10">Pesos</td></tr>
<tr><td>CCC</td><td>ACCIONES CCC &quot;B&quot;</td><td>210</td><td>-</td><td>u$s 2,815126</td><td>07/12/2026</td><td>0,97%</td><td>4,92</td><td>u$s 591</td><td>u$s 1.032</td></tr>
<tr><td></td><td></td><td></td><td></td><td></td><td>Totales</td><td>u$s 591</td><td>u$s 1.032</td></tr></table>
<table><tr><th>Ticker</th><th>Descripción</th><th>Nominales</th><th>Garantías</th><th>Precio</th><th>Fecha</th><th>% de T.</th><th>PPC</th><th>V. Actual</th><th>V. Inicial</th></tr>
<tr><td>GD35</td><td>BONOS REP. ARG.</td><td>1669</td><td>-</td><td>u$s 0,674065</td><td>07/12/2026</td><td>1,84%</td><td>0,82</td><td>u$s 1.125</td><td>u$s 1.375</td></tr>
<tr><td>KO.E</td><td>COCA COLA</td><td>18</td><td>-</td><td>u$s 70,1</td><td>07/12/2026</td><td>1%</td><td>60</td><td>u$s 1.262</td><td>u$s 1.080</td></tr></table>
<table><tr><th>Ticker</th><th>Descripción</th><th>Cuotapartes</th><th>Garantías</th><th>Precio</th><th>Fecha</th><th>% de T.</th><th>PPC</th><th>V. Actual</th><th>V. Inicial</th></tr>
<tr><td>FFF</td><td>Fondo Renta Mixta</td><td>88.38</td><td>-</td><td>u$s 0,448</td><td>04/12/2026</td><td>0,06%</td><td>0,25</td><td>u$s 40</td><td>u$s 22</td></tr></table></body></html>`;

test("MHTML: saca la página principal y decodifica quoted-printable con tildes", () => {
  const html = I.mhtmlToHtml(mhtml(IOL));
  assert.ok(html.includes("Último precio")); assert.ok(html.includes("Compañía Dos"));
  assert.ok(!html.includes(".x{color:red}"));
});
test("Tablas de una página: colspan, entidades, sin scripts ni estilos", () => {
  const rows = I.htmlRows(IOL);
  assert.equal(rows[0][3], "Variación diaria");
  assert.equal(rows[0].length, 9); // el colspan="2" agrega una celda vacía (8 encabezados → 9 columnas)
  assert.equal(rows[0][7], "");
  assert.equal(rows[0][8], "Valorizado");
  assert.ok(!rows.some((r) => r.includes("NO")));
  assert.equal(rows[1][0], "AAAAD Cedear Empresa Uno S.A....");
});
test("Tenencia estilo IOL desde .mhtml: ticker de la celda con descripción, cantidad y valor en US$", () => {
  const r = I.webPageRows(Buffer.from(mhtml(IOL), "utf8").toString("latin1"));
  const h = I.holdingRows(r.rows);
  assert.deepEqual(h, [{ t: "AAAAD", q: 1250, usd: 12762.5 }, { t: "BBB1D", q: 2500, usd: 2623.75 }]);
});
test("Tenencia estilo Balanz desde .html: varias tablas, saltea Pesos y Totales, cuotapartes con punto decimal", () => {
  const r = I.webPageRows(Buffer.from(BALANZ, "utf8").toString("latin1"));
  const h = I.holdingRows(r.rows);
  assert.deepEqual(h.map((x) => x.t), ["CCC", "GD35", "KO.E", "FFF"]);
  assert.equal(h[0].usd, 591); assert.equal(h[1].q, 1669); assert.equal(h[3].q, 88.38); assert.equal(h[2].usd, 1262);
  assert.ok(I.htmlText(BALANZ).includes("Fondo Renta Mixta"));
});
test("Página de operaciones: encuentra el encabezado aunque haya otras tablas antes", () => {
  const html = `<table><tr><td>Menú</td><td>Inicio</td></tr></table><table><tr><th>Fecha</th><th>Tipo de operación</th><th>Ticker</th><th>Cantidad</th><th>Precio</th><th>Importe</th></tr><tr><td>02/12/2026</td><td>Compra</td><td>AAPL</td><td>10</td><td>18.000</td><td>180.000</td></tr></table>`;
  const rows = I.htmlRows(html);
  assert.equal(I.findHeaderRowAny(rows), 1);
  assert.equal(I.findHeaderRowAny([["nada"]]), -1);
});
