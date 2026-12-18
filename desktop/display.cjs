// DesktopCapturer source order is unrelated to the OS display order.
function currentDisplay(screen) {
  return String(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id);
}

function findSource(id, displays, sources) {
  if (!displays.some(d => String(d.id) === id)) return;
  const monitors = sources.filter(s => s.id.startsWith('screen:'));
  const matches = monitors.filter(s => s.display_id === id);
  if (matches.length === 1) return matches[0];
  if (displays.length === 1 && monitors.length === 1 && !monitors[0].display_id) return monitors[0];
}

// All bounds are in desktop coordinates, including displays left of the primary.
function placePin(area, size, occupied) {
  const margin = 16;
  const right = Math.max(0, area.width - size.width - margin);
  const bottom = Math.max(0, area.height - size.height - margin);
  const gap = 12;
  const first = Math.min(72, bottom);
  for (let y = first; y <= bottom; y += size.height + gap) {
    for (let x = right; x >= 0; x -= size.width + gap) {
      const px = x + area.x, py = y + area.y;
      if (!occupied.some(w => w.x < px + size.width + gap && w.x + w.width + gap > px
        && w.y < py + size.height + gap && w.y + w.height + gap > py)) return [px, py];
    }
  }
  // Keep title bars reachable when there is no room for another full image.
  const offset = (occupied.length % 10) * 30;
  return [area.x + Math.max(0, right - offset), area.y + Math.min(bottom, first + offset)];
}

module.exports = { currentDisplay, findSource, placePin };
