/* Configuración pública de Cartera JM (no es secreta: la seguridad la dan las reglas de Firestore y tu cuenta).
 * La clave de Anthropic NO va acá: se carga en Ajustes y queda solo en el navegador. */
window.CARTERA_CONFIG = {
  firebase: {
    apiKey: "AIzaSyD9ZdC1huQ7l4j5hB9Lg1JkUvEjc9YnEvQ",
    authDomain: "cartera-jm.firebaseapp.com",
    projectId: "cartera-jm",
    storageBucket: "cartera-jm.firebasestorage.app",
    messagingSenderId: "1044599504946",
    appId: "1:1044599504946:web:cf0ca40def9ce2ca427c2b"
  },
  ownerEmail: "juliomonti91@gmail.com",                         // tu cuenta de Google (solo esa entra)
  root: "carteras/jm",                    // dónde viven los datos en Firestore
  dataRepo: "https://raw.githubusercontent.com/jmn1235/cartera-datos/main/data/",
  analystSchedule: "8:26 y 18:26 de los días hábiles",
  analystTask: "Cartera JM · Analista (web)"
};
