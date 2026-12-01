// Prueba de firebase/firestore.rules con el emulador de Firestore (corre en GitHub Actions; ver pages.yml).
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where } from "firebase/firestore";

const OWNER = "dueno@example.com", ANALYST = "analista@example.com";
const rules = readFileSync(new URL("../firebase/firestore.rules", import.meta.url), "utf8")
  // sirve con los correos reales ya cargados o con los marcadores {{…}}
  .replace(/(function isOwner\(\)[^\n]*?email == ")[^"]*"/, `$1${OWNER}"`)
  .replace(/(function isAnalyst\(\)[^\n]*?email == ")[^"]*"/, `$1${ANALYST}"`);
const env = await initializeTestEnvironment({ projectId: "demo-cartera-jm", firestore: { rules } });
const R = "carteras/jm";
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, R + "/ops/op1"), { assetId: "KO", qty: 10 });
  await setDoc(doc(db, R + "/assets/KO"), { id: "KO" });
  await setDoc(doc(db, R + "/settings/main"), { brokers: ["IOL"] });
  await setDoc(doc(db, R + "/jobs/j1"), { type: "news", status: "pending", requestedAt: "2026-12-01T10:00:00Z" });
});
const owner = env.authenticatedContext("u-owner", { email: OWNER, email_verified: true }).firestore();
const ownerUnverified = env.authenticatedContext("u-x", { email: OWNER, email_verified: false }).firestore();
const analyst = env.authenticatedContext("u-ana", { email: ANALYST, email_verified: false, firebase: { sign_in_provider: "password" } }).firestore();
const other = env.authenticatedContext("u-other", { email: "otro@example.com", email_verified: true }).firestore();
const anon = env.unauthenticatedContext().firestore();
let n = 0, bad = 0;
async function t(name, p) { n++; try { await p; console.log("OK  " + name); } catch (e) { bad++; console.log("MAL " + name + " — " + e.message); } }

await t("dueño lee operaciones", assertSucceeds(getDoc(doc(owner, R + "/ops/op1"))));
await t("dueño escribe operaciones", assertSucceeds(setDoc(doc(owner, R + "/ops/op2"), { assetId: "NU" })));
await t("dueño borra", assertSucceeds(deleteDoc(doc(owner, R + "/ops/op2"))));
await t("dueño escribe ajustes", assertSucceeds(updateDoc(doc(owner, R + "/settings/main"), { brokers: ["IOL", "Balanz"] })));
await t("dueño crea pedidos", assertSucceeds(setDoc(doc(owner, R + "/jobs/j2"), { type: "thesis", status: "pending" })));
await t("correo del dueño sin verificar no entra", assertFails(getDoc(doc(ownerUnverified, R + "/ops/op1"))));
await t("analista lee pedidos pendientes", assertSucceeds(getDocs(query(collection(analyst, R + "/jobs"), where("status", "==", "pending")))));
await t("analista lee activos", assertSucceeds(getDocs(collection(analyst, R + "/assets"))));
await t("analista NO lee operaciones", assertFails(getDoc(doc(analyst, R + "/ops/op1"))));
await t("analista NO lee ajustes", assertFails(getDoc(doc(analyst, R + "/settings/main"))));
await t("analista marca el pedido en curso", assertSucceeds(updateDoc(doc(analyst, R + "/jobs/j1"), { status: "running", startedAt: "2026-12-01T11:00:00Z" })));
await t("analista NO cambia el contenido del pedido", assertFails(updateDoc(doc(analyst, R + "/jobs/j1"), { type: "taxrules" })));
await t("analista NO crea pedidos", assertFails(setDoc(doc(analyst, R + "/jobs/j9"), { type: "news", status: "pending" })));
await t("analista NO borra pedidos", assertFails(deleteDoc(doc(analyst, R + "/jobs/j1"))));
await t("analista escribe informes", assertSucceeds(setDoc(doc(analyst, R + "/reports/rep-1"), { kind: "news" })));
await t("analista escribe tesis", assertSucceeds(setDoc(doc(analyst, R + "/theses/tesis-ko-1"), { assetId: "KO", status: "borrador" })));
await t("analista NO borra informes", assertFails(deleteDoc(doc(analyst, R + "/reports/rep-1"))));
await t("analista NO escribe operaciones", assertFails(setDoc(doc(analyst, R + "/ops/op3"), { assetId: "X" })));
await t("analista NO escribe activos", assertFails(setDoc(doc(analyst, R + "/assets/X"), { id: "X" })));
await t("otra cuenta de Google NO lee", assertFails(getDoc(doc(other, R + "/ops/op1"))));
await t("otra cuenta de Google NO escribe", assertFails(setDoc(doc(other, R + "/ops/op4"), { assetId: "X" })));
await t("sin sesión NO lee", assertFails(getDoc(doc(anon, R + "/assets/KO"))));
await t("fuera de carteras/jm no hay acceso", assertFails(setDoc(doc(owner, "otra/cosa"), { a: 1 })));
await env.cleanup();
console.log(`${n - bad}/${n} reglas OK`);
process.exit(bad ? 1 : 0);
