// Optional sign-in: keeps progress in the player's account so it follows them between devices.
// The game never depends on it; without a connection players simply keep their progress on the device.
// In the Android app, Google blocks its sign-in page inside the app, so sign-in happens on squaroku.com
// in the phone's browser (app-signin.html), which hands a Google ID token back through a squaroku:// link.
import { mergeProgress, SYNCED_KEYS } from "./cloud-merge.js?v=1";
import { FIREBASE_CONFIG, FIREBASE_SDK, APP_SIGNIN_SCHEME, APP_STATE_PATTERN } from "./firebase-config.js?v=2";

const SITE = "https://squaroku.com";
const IS_APP = Boolean(window.Capacitor);
const EMAIL_KEY = "squaroku-signin-email";
const APP_STATE_KEY = "squaroku-app-signin-state";
// Email apps often open sign-in links in their own browser. That browser then passes the link to the
// page that asked for it through a one-off Firestore document named by a random code in the link.
const HANDOFF_KEY = "squaroku-signin-handoff";
const HANDOFF_PATTERN = /^[A-Za-z0-9_-]{32}$/;
const HANDOFF_LIFETIME = 60 * 60 * 1000;
const HANDOFF_CHECK_EVERY = 4000;
const LINK_PARAMS = ["apiKey", "oobCode", "mode", "lang", "continueUrl", "tenantId", "handoff"];
const SAVE_DELAY = 1500;
// Squaroku is for ages 5 and up, so children must not be asked for an email address or Google account.
const SIGN_IN_AGE = 13;
const AGE_CHECK_KEY = "squaroku-signin-age-check";
const EMAIL_ERRORS = {
  "auth/invalid-email": "Please check your email address.",
  "auth/missing-email": "Please enter your email address.",
  "auth/quota-exceeded": "Too many sign-in emails were sent today. Please continue with Google, or try email again tomorrow.",
  "auth/too-many-requests": "Too many tries. Please wait a few minutes, or continue with Google.",
  "auth/network-request-failed": "You seem to be offline. Please check your connection and try again.",
  "auth/operation-not-allowed": "Email sign-in isn't available yet. Please continue with Google.",
};

const game = window.squarokuGame;
// The game tidies the address bar as it starts, so index.html keeps the address the page opened with.
const startUrl = window.SQUAROKU_START_URL || location.href;
if (new URL(startUrl).searchParams.has("oobCode")) {
  const clean = new URL(location.href);
  for (const param of LINK_PARAMS) clean.searchParams.delete(param);
  history.replaceState(history.state, "", clean);
}

// Only Android has the browser sign-in callback. Other native clients play locally.
if (game && !game.preview && (!IS_APP || window.Capacitor.getPlatform?.() === "android")) {
  start().catch((error) => console.warn("Sign-in is unavailable", error));
}

const randomCode = (bytes) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const escapeHTML = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const GOOGLE_ICON = `<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.2C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>`;

async function start() {
  const fb = await import(FIREBASE_SDK);
  const app = fb.initializeApp(FIREBASE_CONFIG);
  // The app has no pop-ups, so it skips the pop-up helper that getAuth loads.
  const auth = IS_APP
    ? fb.initializeAuth(app, { persistence: [fb.indexedDBLocalPersistence, fb.browserLocalPersistence] })
    : fb.getAuth(app);
  const db = fb.getFirestore(app);
  const accountBtn = document.querySelector("#accountBtn");
  let user = null;
  let lastSaved = null;
  let syncFailed = false;
  let syncing = null;
  let syncAgain = false;
  let saveTimer = null;

  const readLocal = () => {
    const values = {};
    for (const key of SYNCED_KEYS) {
      const value = localStorage.getItem(key);
      if (value !== null) values[key] = value;
    }
    return values;
  };
  // Merges again with what is on the device now, in case the game saved while the account was being read.
  const writeLocal = (values) => {
    const { merged, localChanged, remoteChanged } = mergeProgress(readLocal(), values);
    if (localChanged) {
      for (const key of SYNCED_KEYS) {
        if (merged[key] !== undefined && localStorage.getItem(key) !== merged[key]) localStorage.setItem(key, merged[key]);
      }
      window.dispatchEvent(new Event("squaroku:synced"));
    }
    return remoteChanged;
  };

  async function sync() {
    if (!user) return;
    if (syncing) {
      syncAgain = true;
      return syncing;
    }
    const uid = user.uid;
    syncing = (async () => {
      try {
        const ref = fb.doc(db, "users", uid);
        let fromAccount = null;
        await fb.runTransaction(db, async (transaction) => {
          const snapshot = await transaction.get(ref);
          const remote = (snapshot.exists() && snapshot.data().progress) || {};
          const { merged, localChanged, remoteChanged } = mergeProgress(readLocal(), remote);
          if (remoteChanged || !snapshot.exists()) {
            transaction.set(ref, { progress: merged, updatedAt: fb.serverTimestamp() });
          }
          fromAccount = localChanged ? merged : null;
        });
        if (user?.uid === uid && fromAccount && writeLocal(fromAccount)) syncAgain = true;
        lastSaved = new Date();
        syncFailed = false;
      } catch (error) {
        console.warn("Could not sync progress", error);
        syncFailed = true;
      }
    })();
    await syncing;
    syncing = null;
    if (syncAgain) {
      syncAgain = false;
      return sync();
    }
  }

  const close = () => game.closeModal();
  const failed = (method, error, message) => {
    game.track("sign_in_failed", { method, code: error?.code || "unknown" });
    game.toast(message, 6000);
  };

  // Asks neutrally, without hinting which ages can sign in. Only the outcome is kept, never the age, and
  // only until Squaroku is closed: long enough to stop a second try, but a parent can still sign in later.
  function checkAge() {
    const outcome = sessionStorage.getItem(AGE_CHECK_KEY);
    if (outcome === "sign-in") return showSignIn();
    if (outcome === "play") return showPlayWithoutAccount();
    game.openModal(`<div class="guide-head"><h2>How old are you?</h2>
        <button class="guide-close" id="accountCloseBtn" aria-label="Close">×</button></div>
      <form id="ageForm" class="account-email">
        <label class="visually-hidden" for="playerAge">Your age</label>
        <input id="playerAge" type="number" inputmode="numeric" min="1" max="120" step="1" autocomplete="off" required placeholder="Your age" />
        <button class="btn" type="submit">CONTINUE</button>
      </form>`, () => {
      document.querySelector("#accountCloseBtn").onclick = close;
      document.querySelector("#ageForm").onsubmit = (event) => {
        event.preventDefault();
        const age = Number(document.querySelector("#playerAge").value);
        if (!Number.isInteger(age) || age < 1) return;
        sessionStorage.setItem(AGE_CHECK_KEY, age >= SIGN_IN_AGE ? "sign-in" : "play");
        checkAge();
      };
    });
  }

  function showPlayWithoutAccount() {
    game.openModal(`<h2>You're all set</h2>
      <p>You can play every Squaroku without signing in. Your progress is saved on this device.</p>
      <button class="btn" id="accountCloseBtn">OK</button>`, () => {
      document.querySelector("#accountCloseBtn").onclick = close;
    });
  }

  function showSignIn() {
    game.openModal(`<div class="guide-head"><h2>Sign in</h2>
        <button class="guide-close" id="accountCloseBtn" aria-label="Close sign-in">×</button></div>
      <p>Sign in to keep your solved Squarokus, stats and streaks, and play on any device.</p>
      <button class="btn account-google" id="googleSignInBtn">${GOOGLE_ICON}Continue with Google</button>
      ${IS_APP ? `<p class="sub">Opens your browser to sign in.</p>` : `<p class="account-or">or</p>
      <form id="emailSignInForm" class="account-email">
        <label class="visually-hidden" for="signInEmail">Your email</label>
        <input id="signInEmail" type="email" autocomplete="email" required placeholder="Your email" />
        <button class="btn alt" type="submit">EMAIL ME A SIGN-IN LINK</button>
      </form>
      <p class="sub">No password needed.</p>`}`, () => {
      document.querySelector("#accountCloseBtn").onclick = close;
      document.querySelector("#googleSignInBtn").onclick = async () => {
        if (IS_APP) {
          openBrowserSignIn();
          return;
        }
        try {
          await fb.signInWithPopup(auth, new fb.GoogleAuthProvider());
          game.track("sign_in", { method: "google" });
          close();
          game.toast("Signed in. Your progress is saved.", 2500);
        } catch (error) {
          if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(error?.code)) return;
          failed("google", error, error?.code === "auth/popup-blocked"
            ? "Please allow pop-ups for Squaroku, then try again." : "Sign-in didn't work. Please try again.");
        }
      };
      if (IS_APP) return;
      document.querySelector("#emailSignInForm").onsubmit = async (event) => {
        event.preventDefault();
        const email = document.querySelector("#signInEmail").value.trim();
        if (!email) return;
        try {
          const handoff = randomCode(24);
          await fb.sendSignInLinkToEmail(auth, email, { url: `${location.origin}${location.pathname}?handoff=${handoff}`, handleCodeInApp: true });
          localStorage.setItem(EMAIL_KEY, email);
          localStorage.setItem(HANDOFF_KEY, JSON.stringify({ id: handoff, at: Date.now() }));
          watchHandoff();
          game.track("email_link_sent");
          game.openModal(`<h2 id="checkEmailTitle">Check your email</h2>
            <p>We sent a sign-in link to <b>${escapeHTML(email)}</b>. Tap it, then come back here.</p>
            <p class="sub">Can't see it? Check your spam folder.</p>
            <button class="btn" id="accountCloseBtn">OK</button>`, () => {
            document.querySelector("#accountCloseBtn").onclick = close;
          });
        } catch (error) {
          console.warn("Could not send sign-in email", error);
          failed("email", error, EMAIL_ERRORS[error?.code]
            || `The email couldn't be sent (${error?.code || "unknown error"}). Please try again or continue with Google.`);
        }
      };
    });
  }

  const pendingHandoff = () => {
    try {
      const pending = JSON.parse(localStorage.getItem(HANDOFF_KEY));
      if (HANDOFF_PATTERN.test(pending?.id) && Date.now() - pending.at < HANDOFF_LIFETIME) return pending.id;
    } catch (error) {}
    localStorage.removeItem(HANDOFF_KEY);
    return null;
  };
  let handoffTimer = null;
  let checkingHandoff = false;
  // Looks for a link passed on by the browser that opened the email, while this page is in view.
  async function checkHandoff() {
    const id = pendingHandoff();
    const email = localStorage.getItem(EMAIL_KEY);
    if (user || !id || !email) {
      localStorage.removeItem(HANDOFF_KEY);
      clearInterval(handoffTimer);
      handoffTimer = null;
      return;
    }
    if (checkingHandoff || document.visibilityState !== "visible") return;
    checkingHandoff = true;
    try {
      const ref = fb.doc(db, "signinHandoffs", id);
      const snapshot = await fb.getDoc(ref);
      const link = snapshot.exists() && snapshot.data().link;
      if (typeof link !== "string") return;
      localStorage.removeItem(HANDOFF_KEY);
      try {
        await fb.signInWithEmailLink(auth, email, link);
        localStorage.removeItem(EMAIL_KEY);
        game.track("sign_in", { method: "email" });
        if (document.querySelector("#checkEmailTitle")) game.closeModal();
        game.toast("Signed in. Your progress is saved.", 2500);
      } catch (error) {
        failed("email", error, "That sign-in link has expired or was already used. Please try again.");
      }
      await fb.deleteDoc(ref).catch(() => {});
    } catch (error) {
      console.warn("Could not check for a sign-in link", error);
    } finally {
      checkingHandoff = false;
    }
  }
  function watchHandoff() {
    if (!handoffTimer && pendingHandoff()) handoffTimer = setInterval(checkHandoff, HANDOFF_CHECK_EVERY);
  }

  // Opened from the email in a browser that didn't ask for the link (such as the email app's own):
  // passes the link back to the page that asked for it, or signs in here if the player prefers.
  async function passOnEmailLink(id) {
    try {
      await fb.setDoc(fb.doc(db, "signinHandoffs", id), { link: startUrl, createdAt: fb.serverTimestamp() });
    } catch (error) {
      console.warn("Could not pass on the sign-in link", error);
      return false;
    }
    game.track("email_link_passed_on");
    game.openModal(`<h2>Nearly there</h2>
      <p>Go back to Squaroku where you asked for the link. You'll be signed in there.</p>
      <button class="btn" id="accountCloseBtn">OK</button>
      <button class="btn ghost" id="signInHereBtn">SIGN IN HERE INSTEAD</button>`, () => {
      document.querySelector("#accountCloseBtn").onclick = close;
      document.querySelector("#signInHereBtn").onclick = async () => {
        close();
        await fb.deleteDoc(fb.doc(db, "signinHandoffs", id)).catch(() => {});
        await signInHere();
      };
    });
    return true;
  }
  async function signInHere() {
    const email = localStorage.getItem(EMAIL_KEY) || window.prompt("To finish signing in, please enter your email again.");
    if (!email) return;
    try {
      await fb.signInWithEmailLink(auth, email.trim(), startUrl);
      localStorage.removeItem(EMAIL_KEY);
      localStorage.removeItem(HANDOFF_KEY);
      game.track("sign_in", { method: "email" });
      game.toast("Signed in. Your progress is saved.", 2500);
    } catch (error) {
      failed("email", error, "That sign-in link has expired or was already used. Please try again.");
    }
  }

  // A random code that the browser page must send back, so only a sign-in this app asked for is accepted.
  function openBrowserSignIn() {
    const state = randomCode(24);
    localStorage.setItem(APP_STATE_KEY, state);
    game.track("app_signin_opened");
    close();
    game.toast("Finish signing in in your browser, then come back here.", 4000);
    // The app opens addresses outside itself in the phone's browser.
    location.assign(`${SITE}/app-signin.html#state=${state}`);
  }

  async function finishBrowserSignIn(url) {
    let link;
    try {
      link = new URL(url);
    } catch (error) {
      return;
    }
    if (link.protocol !== `${APP_SIGNIN_SCHEME}:` || link.hostname !== "signin") return;
    const state = link.searchParams.get("state") || "";
    const idToken = link.searchParams.get("id_token") || "";
    const expected = localStorage.getItem(APP_STATE_KEY);
    if (!expected || !APP_STATE_PATTERN.test(state) || state !== expected || !idToken) return;
    localStorage.removeItem(APP_STATE_KEY);
    try {
      await fb.signInWithCredential(auth, fb.GoogleAuthProvider.credential(idToken));
      game.track("sign_in", { method: "google" });
      game.toast("Signed in. Your progress is saved.", 2500);
    } catch (error) {
      console.warn("Could not finish sign-in", error);
      failed("google", error, "Sign-in didn't work. Please try again.");
    }
  }

  function showAccount() {
    const time = lastSaved && lastSaved.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const status = syncFailed
      ? "Your account can't be reached right now. Progress is still saved on this device."
      : `✓ Progress saved to your account${time ? ` · ${time}` : ""}`;
    game.openModal(`<h2>Your account</h2>
      <p>Signed in as <b>${escapeHTML(user.email || user.displayName || "you")}</b></p>
      <p class="sub">${status}</p>
      <button class="btn" id="accountCloseBtn">DONE</button>
      <p class="account-links"><button class="account-signout" id="signOutBtn">Sign out</button> · <button class="account-delete" id="deleteAccountBtn">Delete account</button></p>`, () => {
      document.querySelector("#accountCloseBtn").onclick = close;
      document.querySelector("#signOutBtn").onclick = async () => {
        game.track("sign_out");
        await fb.signOut(auth);
        close();
        game.toast("Signed out. Your progress stays on this device.", 2500);
      };
      document.querySelector("#deleteAccountBtn").onclick = async () => {
        if (!window.confirm("Delete your account and the progress saved in it? Progress on this device stays.")) return;
        const current = user;
        try {
          await fb.deleteDoc(fb.doc(db, "users", current.uid));
          await fb.deleteUser(current);
          game.track("account_deleted");
          close();
          game.toast("Your account has been deleted.", 2500);
        } catch (error) {
          console.warn("Could not delete account", error);
          if (error?.code === "auth/requires-recent-login") {
            await fb.signOut(auth);
            showSignIn();
            game.toast("For safety, please sign in again, then delete.", 3500);
          } else {
            game.toast("Your account couldn't be deleted. Please try again.", 3500);
          }
        }
      };
    });
  }

  window.squarokuCloud = {
    open() {
      game.closeMenu();
      game.track("account_opened", { signed_in: Boolean(user) });
      if (user) showAccount(); else checkAge();
    },
  };

  fb.onAuthStateChanged(auth, (next) => {
    user = next;
    game.setAccount(user?.uid || "");
    document.body.classList.toggle("cloud-in", Boolean(user));
    document.body.classList.toggle("cloud-out", !user);
    accountBtn.querySelector(".label").textContent = user ? "Account" : "Sign in";
    accountBtn.hidden = false;
    // Email sign-ins have no name, so Home keeps its plain greeting for them.
    game.setPlayerName(user?.displayName?.trim().split(/\s+/)[0] || "");
    if (user) sync();
  });

  window.addEventListener("squaroku:saved", () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(sync, SAVE_DELAY);
  });
  // Picks up progress made on another device when the player comes back to this one.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    sync();
    if (pendingHandoff()) checkHandoff();
  });
  window.addEventListener("online", sync);

  if (IS_APP) {
    const appPlugin = window.Capacitor.Plugins?.App;
    if (appPlugin) {
      appPlugin.addListener("appUrlOpen", (event) => finishBrowserSignIn(event?.url));
      const launch = await appPlugin.getLaunchUrl().catch(() => null);
      if (launch?.url) await finishBrowserSignIn(launch.url);
    }
  } else if (fb.isSignInWithEmailLink(auth, startUrl)) {
    const id = new URL(startUrl).searchParams.get("handoff");
    // The browser that asked for the link knows its code; any other passes the link back to it.
    const askedHere = id && pendingHandoff() === id;
    if (askedHere || !HANDOFF_PATTERN.test(id || "") || !(await passOnEmailLink(id))) await signInHere();
  } else {
    watchHandoff();
  }
}
