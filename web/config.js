/* Configuración pública de Cartera JM (no es secreta: la seguridad la dan las reglas de Firestore y tu cuenta).
 * La clave de Anthropic NO va acá: se carga en Ajustes y queda solo en el navegador. */
window.CARTERA_CONFIG = {
  firebase: {
    apiKey: "",
    authDomain: "",
    projectId: "",
    storageBucket: "",
    messagingSenderId: "",
    appId: ""
  },
  ownerEmail: "",                         // tu cuenta de Google (solo esa entra)
  root: "carteras/jm",                    // dónde viven los datos en Firestore
  dataRepo: "https://raw.githubusercontent.com/jmn1235/cartera-datos/main/data/",
  analystSchedule: "8:30 y 18:30 de los días hábiles",
  analystTask: "Cartera JM · Analista"
};
