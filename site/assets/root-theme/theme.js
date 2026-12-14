(() => {
  const appearances = [
    { name: "corp", glyph: "日", label: "Day" },
    { name: "workspace", glyph: "明", label: "Modern" },
    { name: "dev", glyph: "月", label: "Midnight" },
    { name: "yue", glyph: "曰", label: "Speech" },
  ];
  const preferenceKey = "root-enterprise-appearance";
  const root = document.documentElement;
  const stepAngle = 360 / appearances.length;

  function savedIndex() {
    try {
      // Book of We and We the Nameless used a light/dark switch before the dial.
      const legacyDark = localStorage.getItem("wethenameless-appearance") === "moon";
      const saved = localStorage.getItem(preferenceKey) ?? (legacyDark ? "dev" : "corp");
      return Math.max(0, appearances.findIndex(({ name }) => name === saved));
    } catch {
      return 0;
    }
  }

  let turn = savedIndex();
  const activeIndex = () => turn % appearances.length;
  const stylesheet = document.querySelector("link[data-speech-href]");
  const defaultHref = stylesheet?.getAttribute("href");

  function applyAppearance() {
    const { name } = appearances[activeIndex()];
    root.dataset.appearance = name;
    if (stylesheet) {
      const href = name === "yue" ? stylesheet.dataset.speechHref : defaultHref;
      if (stylesheet.getAttribute("href") !== href) stylesheet.href = href;
    }
  }

  applyAppearance();

  function mountSpeechArtwork() {
    if (!root.hasAttribute("data-root-speech")) return;
    const main = document.querySelector("main");
    const first = main?.firstElementChild;
    const ground = first?.hasAttribute("data-root-theme-fixed") ? first.nextElementSibling : main;
    if (!ground) return;

    const artwork = document.createElement("div");
    artwork.className = "root-speech-art";
    artwork.setAttribute("aria-hidden", "true");
    for (const [name, glyphs] of [
      ["cuneiform", "𒀭 𒊩"],
      ["alphabet", "𐤀𐤁𐤂𐤃𐤄𐤅𐤆𐤇𐤈𐤉𐤊𐤋𐤌𐤍𐤎𐤏𐤐𐤑𐤒𐤓𐤔𐤕"],
      ["greek", "Λ ➝ Δ"],
      ["latin", "LꞀ"],
    ]) {
      const mark = document.createElement("span");
      mark.className = `root-speech-${name}`;
      mark.textContent = glyphs;
      artwork.append(mark);
    }
    ground.classList.add("root-speech-ground");
    ground.prepend(artwork);
  }

  document.addEventListener("DOMContentLoaded", () => {
    mountSpeechArtwork();

    const toggle = document.getElementById("appearance-toggle");
    if (!toggle) return;

    const themeColor = document.querySelector('meta[name="theme-color"]') ?? document.createElement("meta");
    themeColor.name = "theme-color";
    if (!themeColor.isConnected) document.head.append(themeColor);

    const dial = document.createElement("span");
    dial.className = "appearance-dial";
    dial.setAttribute("aria-hidden", "true");
    const marks = appearances.map(({ glyph }, index) => {
      const mark = document.createElement("span");
      mark.className = "appearance-mark";
      mark.textContent = glyph;
      mark.style.setProperty("--mark-angle", `${index * stepAngle}deg`);
      dial.append(mark);
      return mark;
    });
    toggle.append(dial);

    function render() {
      applyAppearance();
      const index = activeIndex();
      const active = appearances[index];
      const next = appearances[(index + 1) % appearances.length];
      dial.style.setProperty("--dial-angle", `${-turn * stepAngle}deg`);
      marks.forEach((mark, position) => mark.toggleAttribute("data-active", position === index));
      toggle.setAttribute("aria-label", `Appearance: ${active.glyph} ${active.label}. Switch to ${next.glyph} ${next.label}`);
      toggle.title = `Switch to ${next.glyph} ${next.label}`;
      themeColor.content = getComputedStyle(root).getPropertyValue("--root-bg").trim();
    }

    function restore() {
      turn += (savedIndex() - activeIndex() + appearances.length) % appearances.length;
      render();
    }

    render();
    toggle.hidden = false;

    toggle.addEventListener("click", () => {
      turn += 1;
      render();
      try {
        localStorage.setItem(preferenceKey, appearances[activeIndex()].name);
      } catch {
        // Storage can be disabled while the control is still usable.
      }
    });

    window.addEventListener("pageshow", ({ persisted }) => {
      if (persisted) restore();
    });

    window.addEventListener("storage", ({ key }) => {
      if (key === preferenceKey || key === null) restore();
    });
  });
})();
