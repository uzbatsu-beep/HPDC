// All coordinates are CSS pixels. An illustration may scroll inside its own viewport.
({part, module, theme, width}) => {
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const box = node => node.getBoundingClientRect();
  const style = getComputedStyle;
  const bad = [];
  const check = (ok, reason) => { if (!ok) bad.push(reason); };
  for (const grid of all("#main .dgrid, #main .gloss")) {
    check(grid.scrollWidth <= grid.clientWidth + 1, "clipped grid " + grid.closest(".module")?.id);
  }
  const header = box(document.querySelector("header"));
  const title = box(document.querySelector("#" + module + " h2"));
  const root = document.documentElement;
  const active = document.querySelector(".ptab.on");
  if (innerWidth !== width || root.scrollWidth > root.clientWidth + 1) {
    const spill = all("#main *").filter(el => box(el).right > root.clientWidth + 1 &&
      !el.closest(".tbl-wrap, .iView, .tableFrame, .widget, .tabs")).slice(0,4)
      .map(el => [el.closest(".module")?.id, el.tagName, el.className, Math.round(box(el).right)]);
    bad.push(["overflow", root.scrollWidth, spill]);
  }
  check(Math.abs(parseFloat(style(root).getPropertyValue("--head")) - header.height) < 1, "stale header");
  check(title.top >= header.bottom - .5 && title.top < innerHeight, "title " + title.top + "/" + header.bottom);
  check(document.body.classList.contains("light") === (theme === "light"), "theme");
  check(active.dataset.partBtn === String(part) && active.getAttribute("aria-current") === "page", "part");
  const buttons = all("header button").filter(b => b.offsetWidth);
  check(buttons.filter(b => b.dataset.partBtn).length === 4, "missing tab");
  buttons.forEach((b, i) => {
    const r = box(b);
    const overlaps = buttons.slice(0,i).some(other => {
      const o = box(other);
      return o.left < r.right && o.right > r.left && o.top < r.bottom && o.bottom > r.top;
    });
    check(!overlaps && r.left >= 0 && r.top >= 0 && r.right <= root.clientWidth + .5 &&
      r.bottom <= header.bottom && r.width >= 44 && r.height >= 44 &&
      b.scrollWidth <= b.clientWidth + 1, "button " + (b.id || b.dataset.partBtn));
  });
  const toc = document.querySelector("#tocBtn");
  check(width > 1100 || (buttons.includes(toc) && toc.getAttribute("aria-label")?.includes("Оглавление") &&
    toc.getAttribute("aria-expanded") === "false" && toc.getAttribute("aria-controls") === "sidebar"), "toc");
  const luminance = rgb => {
    const channels = rgb.match(/\d+/g).slice(0,3).map(n => Number(n) / 255);
    return channels.reduce((v,c,i) => v + [.2126,.7152,.0722][i] *
      (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4), 0);
  };
  // A gradient switches immediately. Its text must not fade through a low-contrast colour.
  check(!active.getAnimations({subtree:true}).some(a => a.transitionProperty === "color"), "fading text");
  const ink = luminance(style(active.querySelector(".n")).color);
  const stops = style(active).backgroundImage.match(/rgb\([^)]+\)/g) || [];
  const contrast = Math.min(...stops.map(luminance).map(bg =>
    (Math.max(ink,bg)+.05)/(Math.min(ink,bg)+.05)));
  check(stops.length === 2 && contrast >= 4.5, "contrast " + contrast);
  for (const number of all(".ptab .n")) {
    const range = document.createRange();
    range.selectNodeContents(number);
    check(range.getClientRects().length === 1, "wrapped number");
  }
  return {bad, contrast, gap: title.top - header.bottom};
}
