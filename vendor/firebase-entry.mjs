// Rebuild vendor/firebase.js (see README, "Sign-in"):
//   npm i --no-save firebase@13.5.0 esbuild && npx esbuild vendor/firebase-entry.mjs --bundle --format=esm --minify --target=es2020 --legal-comments=eof --banner:js="/* Firebase JS SDK 13.5.0, Apache-2.0: https://github.com/firebase/firebase-js-sdk */" --outfile=vendor/firebase.js
export { initializeApp } from "firebase/app";
export {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, sendSignInLinkToEmail,
  isSignInWithEmailLink, signInWithEmailLink, signOut, deleteUser,
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, signInWithCredential,
} from "firebase/auth";
export { getFirestore, doc, runTransaction, getDoc, setDoc, deleteDoc, serverTimestamp } from "firebase/firestore/lite";
