// Run after increasing the root font to 20px at 320px viewport width.
() => {
  const all = (s, root = document) => [...root.querySelectorAll(s)];
  const bad = [], ids = [];
  const check = (ok, msg) => { if (!ok) bad.push(msg); };
  const limit = parseFloat(getComputedStyle(document.documentElement).fontSize) * .875;
  let minimum = Infinity;
  const panels = all("#main .iData");
  for (const panel of panels) {
    panel.open = true;
    check(panel.querySelector("dd")?.textContent.trim() && panel.scrollWidth <= panel.clientWidth + 1,
      "data " + panel.closest(".iFrame").dataset.ill);
  }
  for (const f of all("#main .iFrame")) {
    const id = f.dataset.ill;
    ids.push(id);
    const art = f.querySelector(".iArt");
    const w = art.getBoundingClientRect().width;
    for (const label of all("svg text", art)) {
      if (!label.getBoundingClientRect().width) continue;
      const m = label.getScreenCTM();
      const size = parseFloat(getComputedStyle(label).fontSize) * Math.hypot(m.a, m.b);
      minimum = Math.min(minimum, size);
      if (size < limit - .001) {
        bad.push(id + " text " + size);
        break;
      }
    }
    f.querySelector('[data-scale="1"]').click();
    check(art.getBoundingClientRect().width > w && f.scrollWidth <= f.clientWidth + 1, id + " zoom");
    f.querySelector('[data-scale="0"]').click();
    check(Math.abs(art.getBoundingClientRect().width - w) < 1, id + " reset");
  }
  const main = document.querySelector("#main");
  check(!main.querySelector("[sl],[sL]"), "bare sL");
  for (const node of all("svg.fig [stroke-width], .iArt [stroke-width]", main)) {
    check(Math.abs(parseFloat(getComputedStyle(node).strokeWidth) - Number(node.getAttribute("stroke-width"))) < .001,
      "stroke " + node.closest(".module")?.id);
  }
  for (const node of all("rect.sL, .iArt rect[stroke]:not([stroke='none'])", main)) {
    check(getComputedStyle(node).stroke !== "none" && parseFloat(getComputedStyle(node).strokeWidth) > 0,
      "outline " + node.closest(".module")?.id);
  }
  for (const panel of panels) panel.open = false;
  document.documentElement.style.removeProperty("font-size");
  return {ids, panels: panels.length, minimum, bad:bad.slice(0,10)};
}
