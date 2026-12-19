import { initializeApp }

from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";

import { getAuth }

from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

import { getFirestore }

from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {

apiKey: "AIzaSyBloL7BKgnStPPd5lc8DMhkQNsazq9pmr4",

authDomain: "smart-mess-bd.firebaseapp.com",

projectId: "smart-mess-bd",

storageBucket: "smart-mess-bd.firebasestorage.app",

messagingSenderId: "852267654916",

appId: "1:852267654916:web:d49e0282e5c723e60cfa51",

measurementId: "G-5YYFGGLR6E"

};

const app = initializeApp(firebaseConfig);

const auth = getAuth(app);

const db = getFirestore(app);

const functionsRegion = "asia-south1";

export { app, auth, db, functionsRegion };
