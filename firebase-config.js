// Firebase web settings shared by the game's sign-in (cloud.js) and the app's browser sign-in page (app-signin.html).
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyCqpk3kYAQRCsfULBum-DZzbW-F5ps8loo",
  authDomain: "squaroku.firebaseapp.com",
  projectId: "squaroku",
  storageBucket: "squaroku.firebasestorage.app",
  messagingSenderId: "872810141212",
  appId: "1:872810141212:web:379f61b4595ef22b6931d9",
};
export const FIREBASE_SDK = "./vendor/firebase.js?v=13.5.0-3";
// The Android app's package and the link scheme that hands a browser sign-in back to it.
export const APP_PACKAGE = "com.squaroku.app";
export const APP_SIGNIN_SCHEME = "squaroku";
export const APP_STATE_PATTERN = /^[A-Za-z0-9_-]{22,64}$/;
