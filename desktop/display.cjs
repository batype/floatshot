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

module.exports = { currentDisplay, findSource };
