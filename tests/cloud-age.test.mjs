import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const FIREBASE = `
  const fake = () => ({});
  export const initializeApp = fake, getAuth = fake, getFirestore = fake;
  export const isSignInWithEmailLink = () => false;
  export const onAuthStateChanged = (auth, changed) => { globalThis.setUser = changed; changed(null); };
`;
registerHooks({
  resolve: (specifier, context, next) => (specifier.includes("vendor/firebase.js")
    ? { url: `data:text/javascript,${encodeURIComponent(FIREBASE)}`, shortCircuit: true }
    : next(specifier, context)),
});

const storage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
    values,
  };
};
const elements = new Map();
const element = (selector) => {
  if (!elements.has(selector)) elements.set(selector, { value: "", querySelector: () => ({}) });
  return elements.get(selector);
};
let modal = "";
Object.assign(globalThis, {
  location: new URL("https://example.test/"),
  localStorage: storage(),
  sessionStorage: storage(),
  document: { body: { classList: { toggle() {} } }, querySelector: element, addEventListener() {} },
  window: {
    addEventListener() {},
    squarokuGame: {
      openModal: (html, bind) => { elements.clear(); modal = html; bind?.(); },
      closeModal: () => { modal = ""; },
      closeMenu() {}, setAccount() {}, setPlayerName() {}, toast() {}, track() {},
    },
  },
});
await import("../cloud.js");
while (!window.squarokuCloud || !globalThis.setUser) await new Promise((done) => setTimeout(done, 5));

const answer = (age) => {
  element("#playerAge").value = String(age);
  element("#ageForm").onsubmit({ preventDefault() {} });
};

test("sign-in asks for age first and is never offered to a child, even on a second try", () => {
  for (const age of [5, 12]) {
    sessionStorage.clear();
    window.squarokuCloud.open();
    assert.match(modal, /How old are you/);
    assert.doesNotMatch(modal, /13|googleSignInBtn/);
    answer(age);
    assert.match(modal, /without signing in/);
    window.squarokuCloud.open();
    assert.doesNotMatch(modal, /How old are you|googleSignInBtn|signInEmail/);
    assert.ok(![...sessionStorage.values.values()].includes(String(age)));
  }
});

test("players aged 13 and over reach sign-in, and an invalid age does not", () => {
  sessionStorage.clear();
  window.squarokuCloud.open();
  for (const invalid of ["", "0", "-20", "12.5"]) {
    answer(invalid);
    assert.match(modal, /How old are you/);
  }
  answer(13);
  assert.match(modal, /googleSignInBtn/);
  assert.match(modal, /signInEmail/);
});
