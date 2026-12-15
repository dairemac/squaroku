// App-only: connects the web game to native Android vibration and sharing.
(() => {
  document.documentElement.classList.add("app");
  const plugins = (window.Capacitor && window.Capacitor.Plugins) || {};
  const { Haptics, Share } = plugins;
  const SITE = "https://squaroku.com";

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
  const toSite = (text) => String(text).replace(/https?:\/\/localhost(?::\d+)?/g, SITE);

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
