(() => {
  const appearances = [
    { name: "corp", glyph: "日", stylesheet: "corp.css", color: "#181714" },
    { name: "workspace", glyph: "明", stylesheet: "style.css", color: "#211d23" },
    { name: "dev", glyph: "月", stylesheet: "dev.css", color: "#131317" },
    { name: "yue", glyph: "曰", stylesheet: "yue.css", color: "#2b2520" },
  ];
  const rebuses = new Map([
    ["we the nameless", "山三"], ["ceo & founder", "CEO & Fo一d二"],
    ["senior software developer", "SS Devel."],
    ["book", "書"], ["books", "書👞"], ["kid", "孩"], ["kids", "孩"],
    ["we", "咱們"], ["go", "狗"], ["new", "女"], ["root", "根"], ["you", "曰"],
    ["code", "code"], ["water", "水"], ["fire", "火"], ["god", "神"],
    ["word", "言"], ["people", "人"], ["name", "名"],
  ]);
  const digraphs = { er: "ɚ", ng: "ŋ", sh: "ʃ" };
  const restoreCopy = [];
  const preferenceKey = "root-enterprise-appearance";
  const stylesheet = document.getElementById("appearance-style");
  const themeColor = document.querySelector('meta[name="theme-color"]');

  function savedAppearance() {
    try {
      const saved = localStorage.getItem(preferenceKey);
      return appearances.find(({ name }) => name === saved);
    } catch {
      return undefined;
    }
  }

  let selected = savedAppearance() ?? appearances[0];

  function applyAppearance(appearance) {
    const href = `${appearance.stylesheet}?v=ld`;
    if (stylesheet.getAttribute("href") !== href) {
      stylesheet.href = href;
    }
    document.documentElement.dataset.appearance = appearance.name;
    themeColor.content = appearance.color;
  }

  function zanmenText(text) {
    const tokens = /https?:\/\/[^\s<>]+|[a-z\d._%+-]+@[a-z\d.-]+\.[a-z]{2,}|(?:[a-z\d-]+\.)+[a-z]{2,}(?:\/[^\s<>]*)?|\b(?:we\s+the\s+nameless|ceo\s+&\s+founder|senior\s+software\s+developer|[a-z]+)\b/gi;
    return text.replace(tokens, (token) => {
      const replacement = rebuses.get(token.toLowerCase().replace(/\s+/g, " "));
      if (replacement !== undefined) return replacement;
      return /^[a-z]+$/i.test(token) ? token.replace(/er|ng|sh/gi, (pair) => digraphs[pair.toLowerCase()]) : token;
    });
  }

  function yueTitle() {
    const word = document.createElement("a");
    word.href = "https://en.wiktionary.org/wiki/%E6%9B%B0";
    word.textContent = "曰";
    const pronunciation = document.createElement("a");
    pronunciation.href = "https://ipa-reader.com/";
    pronunciation.textContent = "/*ɢʷad/";
    const title = document.createDocumentFragment();
    title.append("OT ", word, " ", pronunciation);
    return title;
  }

  function rewriteNode(node) {
    const original = node.data;
    const parts = original.split(/\b(?:old\s+testament\s+god|god\s+of\s+the\s+old\s+testament)\b/i);
    if (parts.length > 1 && !node.parentElement.closest("a")) {
      const wrapper = document.createElement("span");
      parts.forEach((part, index) => {
        if (index) wrapper.append(yueTitle());
        wrapper.append(zanmenText(part));
      });
      node.replaceWith(wrapper);
      restoreCopy.push(() => wrapper.replaceWith(node));
      return;
    }

    const updated = node.parentElement.id === "books" ? "shoes" : zanmenText(original);
    if (updated === original) return;
    node.data = updated;
    restoreCopy.push(() => { node.data = original; });
  }

  function setZanmen(enabled) {
    if (!enabled) {
      for (const restore of restoreCopy.splice(0)) restore();
      return;
    }

    // The copy editor works with source wording and its own editable spans.
    if (document.getElementById("changes-data") || restoreCopy.length) return;
    const walker = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT);
    const skip = "[data-preserve-copy], .root-section, .story-copy > p, script, style, code, pre, [hidden], [aria-hidden='true'], [contenteditable], a[href^='mailto:']";
    const nodes = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement.closest(skip)) nodes.push(node);
    }
    nodes.forEach(rewriteNode);
  }

  applyAppearance(selected);

  document.addEventListener("DOMContentLoaded", () => {
    const toggle = document.getElementById("appearance-toggle");
    const icon = toggle.querySelector(".appearance-icon");

    function nextAppearance() {
      return appearances[(appearances.indexOf(selected) + 1) % appearances.length];
    }

    function render() {
      applyAppearance(selected);
      setZanmen(selected.name === "yue");
      icon.textContent = selected.glyph;
      const label = `switch to ${nextAppearance().glyph}`;
      toggle.setAttribute("aria-label", label);
      toggle.title = label;
    }

    render();
    toggle.hidden = false;

    toggle.addEventListener("click", () => {
      selected = nextAppearance();
      render();

      try {
        localStorage.setItem(preferenceKey, selected.name);
      } catch {
        // Keep the selected appearance for this page.
      }
    });

    window.addEventListener("pageshow", ({ persisted }) => {
      if (!persisted) return;
      const saved = savedAppearance();
      if (!saved || saved === selected) return;
      selected = saved;
      render();
    });
  });
})();
