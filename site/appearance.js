(() => {
  const appearances = [
    { name: "corp", glyph: "日", label: "Day", stylesheet: "corp.css", color: "#f8f5eb" },
    { name: "workspace", glyph: "明", label: "Midpoint", stylesheet: "corp.css", color: "#898687" },
    { name: "dev", glyph: "月", label: "Midnight", stylesheet: "corp.css", color: "#191722" },
    { name: "yue", glyph: "曰", label: "Speech", stylesheet: "yue.css", color: "#f0e7d5" },
  ];
  const preferenceKey = "root-enterprise-appearance";
  const stylesheet = document.getElementById("appearance-style");
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const stepAngle = 360 / appearances.length;

  function savedIndex() {
    try {
      const saved = localStorage.getItem(preferenceKey);
      return Math.max(0, appearances.findIndex(({ name }) => name === saved));
    } catch {
      return 0;
    }
  }

  let turn = savedIndex();
  const activeIndex = () => turn % appearances.length;

  function applyAppearance() {
    const appearance = appearances[activeIndex()];
    document.documentElement.dataset.appearance = appearance.name;
    if (stylesheet) {
      const href = `${appearance.stylesheet}?v=theme-dial`;
      if (stylesheet.getAttribute("href") !== href) stylesheet.href = href;
    }
    if (themeColor) themeColor.content = appearance.color;
  }

  applyAppearance();

  document.addEventListener("DOMContentLoaded", () => {
    const toggle = document.getElementById("appearance-toggle");
    if (!toggle) return;

    const dial = document.createElement("span");
    dial.className = "appearance-dial";
    dial.setAttribute("aria-hidden", "true");
    const marks = appearances.map(({ glyph }, index) => {
      const mark = document.createElement("span");
      mark.className = "appearance-mark";
      mark.dataset.glyph = glyph;
      mark.textContent = glyph;
      mark.style.setProperty("--mark-angle", `${index * stepAngle}deg`);
      dial.append(mark);
      return mark;
    });
    toggle.append(dial);

    function render() {
      applyAppearance();
      const active = appearances[activeIndex()];
      const next = appearances[(activeIndex() + 1) % appearances.length];
      dial.style.setProperty("--dial-angle", `${-turn * stepAngle}deg`);
      marks.forEach((mark, index) => mark.toggleAttribute("data-active", index === activeIndex()));
      toggle.setAttribute("aria-label", `Appearance: ${active.glyph} ${active.label}. Switch to ${next.glyph} ${next.label}`);
      toggle.title = `Switch to ${next.glyph} ${next.label}`;
    }

    render();
    toggle.hidden = false;

    toggle.addEventListener("click", () => {
      turn += 1;
      render();
      try {
        localStorage.setItem(preferenceKey, appearances[activeIndex()].name);
      } catch {
        // The dial still works for the rest of this visit.
      }
    });

    window.addEventListener("pageshow", ({ persisted }) => {
      if (!persisted) return;
      turn += (savedIndex() - activeIndex() + appearances.length) % appearances.length;
      render();
    });
  });
})();
