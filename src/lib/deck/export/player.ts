import { TRANSITION_MS } from "../config.ts";
import { SWIPE_MIN_PX, TAP_BACK_ZONE, TAP_MAX_MOVE_PX, TAP_MAX_MS } from "../stage.ts";

// The small program inside a saved surprise. A saved copy is one HTML file that must work with no website behind it, so
// it cannot run this app's own code; this is the same behavior written as plain JavaScript:
// moving between slides (buttons, arrow keys, swipes and taps, with the deck's transition), playing and pausing videos
// (only one at a time, and a video stops when its slide is left), and turning the embedded pictures and videos back into
// files the page can show.
//
// PLAYER_LOGIC holds the decisions (which slide next, which animation, what a gesture means). A test runs it next to
// the real functions in stage.ts on many inputs, so the two cannot drift apart. PLAYER_MAIN holds the wiring to the page.

export const PLAYER_LOGIC = String.raw`
var SWIPE_MIN_PX = ${SWIPE_MIN_PX}, TAP_MAX_MOVE_PX = ${TAP_MAX_MOVE_PX}, TAP_MAX_MS = ${TAP_MAX_MS}, TAP_BACK_ZONE = ${TAP_BACK_ZONE};
function stepIndex(index, direction, count) {
  var target = direction === "next" ? index + 1 : index - 1;
  return Math.max(0, Math.min(count - 1, target));
}
function entranceFor(transition, direction) {
  if (transition === "fade") return "fade";
  if (transition === "zoom") return "zoom";
  if (transition === "slide") return direction === "next" ? "slide-next" : "slide-prev";
  return null;
}
function decideGesture(input) {
  var dx = input.dx, dy = input.dy, elapsedMs = input.elapsedMs, startFraction = input.startFraction;
  if (![dx, dy, elapsedMs, startFraction].every(Number.isFinite)) return null;
  if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > 1.5 * Math.abs(dy)) return dx < 0 ? "next" : "prev";
  if (Math.abs(dx) <= TAP_MAX_MOVE_PX && Math.abs(dy) <= TAP_MAX_MOVE_PX && elapsedMs <= TAP_MAX_MS) {
    return startFraction < TAP_BACK_ZONE ? "prev" : "next";
  }
  return null;
}
`;

export const PLAYER_MAIN = String.raw`
var cfg = JSON.parse(document.getElementById("fq-config").textContent);
var C = cfg.classes;
var stage = document.querySelector("[data-fq-stage]");
var layers = Array.prototype.slice.call(stage.children);
var prevBtn = document.querySelector("[data-fq-prev]");
var nextBtn = document.querySelector("[data-fq-next]");
var statusEl = document.querySelector("[data-fq-status]");
var dots = Array.prototype.slice.call(document.querySelectorAll("[data-fq-dot]"));
var index = 0, prevIndex = null, timer = 0, playingNow = null;

function setLayer(layer, state, entrance) {
  var cls = C.layer + " " + (state === "top" ? C.top + (entrance ? " " + C.enter[entrance] : "") : state === "below" ? C.below : C.off);
  layer.className = cls;
  if (state === "top" && entrance) layer.setAttribute("data-entering", entrance); else layer.removeAttribute("data-entering");
}

function render(entrance) {
  layers.forEach(function (layer, i) {
    setLayer(layer, i === index ? "top" : i === prevIndex ? "below" : "off", i === index ? entrance : null);
    if (i !== index) {
      var vids = layer.getElementsByTagName("video");
      for (var v = 0; v < vids.length; v++) vids[v].pause();
    }
  });
  if (prevBtn) prevBtn.disabled = index === 0;
  if (nextBtn) nextBtn.disabled = index === layers.length - 1;
  dots.forEach(function (d, i) { d.className = i === index ? C.dot + " " + C.dotActive : C.dot; });
  if (statusEl) statusEl.textContent = "Slide " + (index + 1) + " of " + layers.length;
}

function go(direction) {
  var next = stepIndex(index, direction, layers.length);
  if (next === index) return;
  var entrance = entranceFor(cfg.transition, direction);
  prevIndex = entrance ? index : null;
  index = next;
  clearTimeout(timer);
  render(entrance);
  if (entrance) timer = setTimeout(function () { prevIndex = null; render(null); }, cfg.transitionMs + 60);
}

if (prevBtn) prevBtn.addEventListener("click", function () { go("prev"); });
if (nextBtn) nextBtn.addEventListener("click", function () { go("next"); });

var press = null;
stage.addEventListener("pointerdown", function (e) {
  var r = stage.getBoundingClientRect();
  press = { x: e.clientX, y: e.clientY, t: Date.now(), fraction: r.width > 0 ? (e.clientX - r.left) / r.width : 0.5 };
});
stage.addEventListener("pointerup", function (e) {
  var s = press;
  press = null;
  if (!s) return;
  var g = decideGesture({ dx: e.clientX - s.x, dy: e.clientY - s.y, elapsedMs: Date.now() - s.t, startFraction: s.fraction });
  if (g) go(g);
});
stage.addEventListener("pointercancel", function () { press = null; });
stage.addEventListener("keydown", function (e) {
  if (e.key === "ArrowRight") go("next"); else if (e.key === "ArrowLeft") go("prev");
});

function placeholder(node, text) {
  var box = document.createElement("div");
  box.className = C.missing;
  box.textContent = text;
  node.parentNode.replaceChild(box, node);
}

function markButton(btn, playing) {
  btn.className = C.playButton + (playing ? " " + C.playing : "");
  btn.textContent = playing ? "❚❚" : "▶";
  btn.setAttribute("aria-label", playing ? "Pause video" : "Play video");
}

Array.prototype.forEach.call(stage.querySelectorAll("." + C.playButton), function (btn) {
  var video = btn.parentNode.querySelector("video");
  if (!video) return;
  function unavailable() {
    var parent = btn.parentNode;
    parent.removeChild(btn);
    placeholder(video, "Video unavailable");
    if (playingNow === video) playingNow = null;
  }
  var keep = function (e) { e.stopPropagation(); };
  btn.addEventListener("pointerdown", keep);
  btn.addEventListener("pointerup", keep);
  btn.addEventListener("click", function () {
    if (!video.paused) { video.pause(); return; }
    var p = video.play();
    if (p && p.catch) p.catch(function (err) { if (err && err.name === "NotSupportedError") unavailable(); });
  });
  video.addEventListener("play", function () {
    if (playingNow && playingNow !== video) playingNow.pause();
    playingNow = video;
    markButton(btn, true);
  });
  video.addEventListener("pause", function () { if (playingNow === video) playingNow = null; markButton(btn, false); });
  video.addEventListener("ended", function () { markButton(btn, false); });
  video.addEventListener("error", unavailable);
  video.addEventListener("loadedmetadata", function () {
    if (video.currentTime === 0 && video.paused) { try { video.currentTime = 0.001; } catch (err) { /* the first frame is only a nicety */ } }
  });
});

// The pictures and videos travel inside the file as text (base64). Turn each back into a file the page can show,
// pictures first and in slide order, so the first slide is ready quickly; a video is only decoded after the pictures.
var blobs = {};
var texts = {};
Array.prototype.forEach.call(document.querySelectorAll("script[data-fq-media]"), function (s) { texts[s.getAttribute("data-fq-media")] = s; });
function tick() { return new Promise(function (resolve) { setTimeout(resolve, 0); }); }
function decode(text, type) {
  var CH = 4 * 1024 * 1024, pieces = [];
  for (var p = 0; p < text.length; p += CH) {
    var bin = atob(text.slice(p, p + CH)), arr = new Uint8Array(bin.length);
    for (var k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
    pieces.push(arr);
  }
  return new Blob(pieces, { type: type });
}
function urlFor(id) {
  if (blobs[id]) return blobs[id];
  var s = texts[id];
  if (!s) return null;
  var url = URL.createObjectURL(decode(s.textContent, s.getAttribute("data-type")));
  s.parentNode.removeChild(s);
  delete texts[id];
  blobs[id] = url;
  return url;
}
var mediaNodes = Array.prototype.slice.call(document.querySelectorAll("img[data-fq-media], video[data-fq-media]"));
mediaNodes.sort(function (a, b) { return (a.tagName === "VIDEO" ? 1 : 0) - (b.tagName === "VIDEO" ? 1 : 0); });
mediaNodes.forEach(function (n) {
  if (n.tagName === "IMG") n.addEventListener("error", function () { placeholder(n, "Picture unavailable"); });
});
(async function () {
  for (var i = 0; i < mediaNodes.length; i++) {
    await tick();
    var node = mediaNodes[i];
    if (!node.parentNode) continue;
    var url;
    try { url = urlFor(node.getAttribute("data-fq-media")); } catch (err) { url = null; }
    if (url === null) { placeholder(node, node.tagName === "VIDEO" ? "Video unavailable" : "Picture unavailable"); continue; }
    node.src = url;
  }
})();

render(null);
`;

/** The whole program: runs at once, in its own scope, once the page above it exists. */
export const PLAYER_SOURCE = `(function(){"use strict";${PLAYER_LOGIC}${PLAYER_MAIN}})();`;

/** How long the entering slide takes, written into the saved file so it is the same as in the viewer. */
export const PLAYER_TRANSITION_MS = TRANSITION_MS;
