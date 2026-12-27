// App-only: connects the web game to Android App Links, native haptics and sharing.
(() => {
  document.documentElement.classList.add("app");
  const plugins = (window.Capacitor && window.Capacitor.Plugins) || {};
  const { App, Haptics, Share } = plugins;
  const SITE = "https://squaroku.com";

  // Capacitor retains the launch intent until the first listener. Reading getLaunchUrl
  // on every page load would send players back to the original link after navigation.
  if (App && window.Capacitor.getPlatform?.() !== "ios") {
    App.addListener("appUrlOpen", ({ url }) => {
      let link;
      try {
        link = new URL(url);
      } catch (error) {
        console.warn("Could not read the app link", error);
        return;
      }
      if ((link.origin !== SITE && link.origin !== "http://squaroku.com") ||
          (link.pathname !== "/" && link.pathname !== "/index.html")) return;
      const destination = `${location.origin}/${link.search}${link.hash}`;
      if (destination !== location.href && window.squarokuGame?.canLeave() !== false) {
        location.replace(destination);
      }
    });
  }

  if (Haptics) {
    navigator.vibrate = (pattern) => {
      const parts = Array.isArray(pattern) ? pattern : [pattern];
      let delay = 0;
      parts.forEach((ms, i) => {
        if (i % 2 === 0 && ms > 0) setTimeout(() => Haptics.vibrate({ duration: ms }), delay);
        delay += ms;
      });
      return true;
    };
  }

  // Links shared from the app should open the website, not the app's local address.
  const toSite = (text) => String(text).replace(/(?:https?|capacitor):\/\/localhost(?::\d+)?(?=[/?#\s]|$)/g, SITE);

  if (Share) {
    navigator.share = (data = {}) =>
      Share.share({ text: toSite(data.text || ""), url: data.url ? toSite(data.url) : undefined, dialogTitle: "Share Squaroku" })
        .catch((err) => {
          if (/cancel/i.test(String(err && err.message))) throw new DOMException("Share cancelled", "AbortError");
          throw err;
        });
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    const write = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = (text) => write(toSite(text));
  }
})();
