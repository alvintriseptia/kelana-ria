import { OrthographicCamera, Vector3 } from "three";
import streets from "./streets.json";
// Blok M • local metre grid. North is always up. Height is a stylized game layer.
export const venues = [
  [-6.243501, 106.798874],
  [-6.244574, 106.800616],
  [-6.243403, 106.80201],
];
const localPoint = ([lat, lon]) => [
  (lon - 106.8003) * 110663,
  (-6.24385 - lat) * 110588,
];
export function buildCity(host, ownerColor) {
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d"),
    camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 5000);
  canvas.setAttribute("aria-label", "Peta Blok M. Geser untuk menjelajah.");
  host.prepend(canvas);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const pins = venues.map(localPoint),
    widthBy = {
      primary: 12,
      secondary: 10,
      tertiary: 8,
      residential: 5.5,
      busway: 3.6,
      service: 3.2,
      living_street: 4,
      cycleway: 2,
      steps: 1.6,
      footway: 1.7,
      pedestrian: 2.7,
    };
  const targets = [28198231, 516775426, 521952304],
    accent = ["#55e8b1", "#ff907e", "#76cfff"];
  let W,
    H,
    ratio,
    scale = 1,
    base = 1,
    z = 1,
    offset = [0, 0],
    tilted = true,
    sy = 1,
    dy = 0,
    dirty = false,
    pointer = new Map(),
    me = null,
    locating = false;
  const data = streets
    .map(([type, name, id, p]) => {
      const path = new Path2D();
      p.forEach(([x, y], j) => (j ? path.lineTo(x, y) : path.moveTo(x, y)));
      const xs = p.map((v) => v[0]),
        ys = p.map((v) => v[1]),
        l = Math.min(...xs),
        r = Math.max(...xs),
        t = Math.min(...ys),
        b = Math.max(...ys);
      const size = (r - l) * (b - t),
        height =
          type === "house"
            ? id === 539176312
              ? 3
              : id === 516775426
                ? 13
                : Math.min(26, 5 + Math.sqrt(size) * 0.145 + (id % 5))
            : 0;
      return {
        type,
        name,
        id,
        p,
        path,
        l,
        r,
        t,
        b,
        height,
        target: targets.indexOf(id),
      };
    })
    .sort((a, b) => a.b - b.b);
  const rails = data.filter((x) => x.type === "mrt");
  const marks = [
    ["Plaza Blok M", -6.24432, 106.79753],
    ["M Bloc Space", -6.2413, 106.79888],
    ["Pasaraya", -6.24425, 106.80282],
    ["Blok M Hub", -6.24357, 106.8003],
  ];
  const dest = host.querySelector.bind(host);
  host.insertAdjacentHTML(
    "beforeend",
    '<div class="north"><span>▲</span>U</div><div class="maptools"><button id="viewType">2D</button><button id="locate" aria-label="Tampilkan lokasi saya" title="Lokasi saya"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/></svg></button></div><div class="mapfoot"><div id="ruler"></div><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a></div><div class="mapmsg" hidden role="status"></div>',
  );
  let msgTimer;
  function message(s) {
    const el = dest(".mapmsg");
    el.textContent = s;
    el.hidden = false;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => (el.hidden = true), 4600);
  }
  dest("#viewType").onclick = () => {
    tilted = !tilted;
    dest("#viewType").textContent = tilted ? "2D" : "3D";
    invalidate();
  };
  dest("#locate").onclick = () => {
    if (locating) return;
    if (!navigator.geolocation) {
      message("Lokasi tidak tersedia di browser ini.");
      return;
    }
    locating = true;
    message("Mencari posisi perangkat…");
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        locating = false;
        let p = localPoint([c.latitude, c.longitude]);
        if (Math.abs(p[0]) > 540 || Math.abs(p[1]) > 590) {
          message("Lokasimu di luar papan Blok M.");
          return;
        }
        me = { p, accuracy: c.accuracy };
        offset = [...p];
        invalidate();
        message("Posisi saat ini • akurasi ±" + Math.ceil(c.accuracy) + " m");
      },
      () => {
        locating = false;
        message("Posisi tidak tersedia. Peta tetap bisa digeser.");
      },
      { timeout: 8500, maximumAge: 10000, enableHighAccuracy: true },
    );
  };
  function invalidate() {
    if (!dirty) {
      dirty = true;
      requestAnimationFrame(draw);
    }
  }
  function resize() {
    W = host.clientWidth;
    H = host.clientHeight;
    if (!W || !H) return;
    ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = W * ratio;
    canvas.height = H * ratio;
    base = Math.max(
      W / 1220,
      H / 1280,
      Math.min((W - 140) / 360, (H - 138) / 166, 2.5),
    );
    invalidate();
  }
  new ResizeObserver(resize).observe(host);
  new MutationObserver(() => invalidate()).observe(host, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  document.fonts.ready.then(invalidate);
  function project() {
    const a = tilted ? 0.69 : 0;
    scale = Math.max(base * z, W / 1270, H / (1280 * Math.cos(a)));
    sy = Math.cos(a);
    dy = Math.sin(a);
    let hw = W / scale / 2,
      hh = H / scale / 2;
    offset[0] = clamp(offset[0], -680 + hw, 611 - hw);
    offset[1] = clamp(offset[1], -745 + hh / sy, 678 - hh / sy);
    camera.position.set(offset[0], 1500 * sy, offset[1] + 1500 * dy);
    camera.up.set(0, 0, -1);
    camera.lookAt(offset[0], 0, offset[1]);
    Object.assign(camera, { left: -hw, right: hw, bottom: -hh, top: hh });
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  function screen(p, h = 0) {
    const v = new Vector3(p[0], h, p[1]).project(camera);
    return [((1 + v.x) * W) / 2, ((1 - v.y) * H) / 2];
  }
  function ground(h = 0) {
    let [x, y] = screen([0, 0], h);
    ctx.setTransform(
      ratio * scale,
      0,
      0,
      ratio * scale * sy,
      ratio * x,
      ratio * y,
    );
  }
  function flat() {
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  function stroke(m, c, w) {
    ctx.strokeStyle = c;
    ctx.lineWidth = w;
    ctx.stroke(m.path);
  }
  function fill(m, c) {
    ctx.fillStyle = c;
    ctx.fill(m.path);
  }
  function owner(i) {
    return ownerColor(i) || accent[i];
  }
  function draw() {
    dirty = false;
    if (!W || !H || !host.offsetWidth) return;
    project();
    flat();
    ctx.fillStyle = "#10253b";
    ctx.fillRect(0, 0, W, H);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const visible = data.filter(
      (m) =>
        m.r >= offset[0] - W / scale / 2 - 40 &&
        m.l <= offset[0] + W / scale / 2 + 40 &&
        m.b >= offset[1] - H / scale / sy / 2 - 40 &&
        m.t <= offset[1] + H / scale / sy / 2 + 40,
    );
    ground();
    for (const m of visible) {
      if (m.type === "green") {
        fill(m, "#146054");
        stroke(m, "#277866", 1.1);
      }
      if (m.type === "water") stroke(m, "#1977a0", 5);
      if (m.type === "depot") fill(m, "#1a4761");
    }
    const roads = visible.filter((m) => widthBy[m.type]),
      houses = visible.filter((m) => m.height);
    for (let m of roads)
      if (widthBy[m.type] >= 3) stroke(m, "#0a1729", widthBy[m.type] + 1.7);
    for (let m of roads) {
      let w = widthBy[m.type];
      if (w < 3) ctx.setLineDash([1.5, 2.3]);
      stroke(
        m,
        w >= 8
          ? "#536985"
          : m.type === "busway"
            ? "#427e97"
            : w < 3
              ? "#578597"
              : "#344d67",
        w,
      );
      ctx.setLineDash([]);
    }
    ctx.setLineDash([3, 4]);
    for (let m of roads) if (widthBy[m.type] >= 8) stroke(m, "#8a9bb1", 0.5);
    ctx.setLineDash([]);
    for (let m of houses) {
      const h = m.height;
      if (tilted) {
        ground();
        ctx.fillStyle = "#0b1b31";
        let d = (h * dy) / sy;
        for (let i = 1; i < m.p.length; i++) {
          let [x, y] = m.p[i - 1],
            [u, v] = m.p[i];
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(u, v);
          ctx.lineTo(u, v - d);
          ctx.lineTo(x, y - d);
          ctx.fill();
        }
      }
      ground(h);
      fill(m, ["#2a4765", "#243e5d", "#314d6b", "#253c59"][m.id % 4]);
      stroke(m, "#496785", Math.max(0.45, 0.75 / scale));
    }
    ground();
    for (let m of rails) {
      stroke(m, "#09253f", 5);
      stroke(m, "#4fb5d8", 2.6);
    }
    for (let m of visible)
      if (m.target !== -1) {
        let c = owner(m.target);
        ground(m.height);
        fill(m, c + "42");
        stroke(m, c, 2.1 / scale);
      }
    flat();
    const reserved = [];
    let reserve = (x, y, w, h) =>
      reserved.push([x - w / 2, y - h / 2, x + w / 2, y + h / 2]);
    let free = (x, y, w, h) =>
      x > w / 2 + 4 &&
      x < W - w / 2 - 4 &&
      y > h / 2 + 4 &&
      y < H - h / 2 - 5 &&
      !reserved.some(
        ([l, t, r, b]) =>
          x + w / 2 > l && x - w / 2 < r && y + h / 2 > t && y - h / 2 < b,
      );
    reserve(W - 67, H - 31, 186, 76);
    reserve(W - 30, 50, 80, 110);
    reserve(73, H - 19, 158, 48);
    reserve(30, 28, 65, 58);
    host.querySelectorAll(".pin").forEach((el, i) => {
      let [x, y] = screen(pins[i], i === 1 ? 13 : 0),
        c = owner(i),
        w = el.offsetWidth,
        h = el.offsetHeight;
      el.style.setProperty("--team", c);
      el.style.left = x + "px";
      el.style.top = y - 17 + "px";
      el.style.visibility =
        x < 0 || x > W || y < 0 || y > H ? "hidden" : "visible";
      if (el.style.visibility === "hidden") return;
      reserve(x, y - 14 - h / 2, w + 12, h + 31);
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, 7);
      ctx.fillStyle = c;
      ctx.shadowColor = c;
      ctx.shadowBlur = 14;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#071931";
      ctx.lineWidth = 3;
      ctx.stroke();
    });
    function label(txt, x, y, angle = 0, kind = 0) {
      ctx.font = (kind ? "bold 12px" : "11px") + " body, sans-serif";
      let tw = ctx.measureText(txt).width + 12,
        ww = Math.abs(Math.cos(angle)) * tw + 16 * Math.abs(Math.sin(angle)),
        hh = Math.abs(Math.sin(angle)) * tw + 18;
      if (!free(x, y, ww, hh)) return false;
      reserve(x, y, ww + 6, hh + 6);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.strokeStyle = "#0b1d34";
      ctx.lineWidth = 4;
      ctx.strokeText(txt, 0, 0);
      ctx.fillStyle = kind === 2 ? "#82e0ff" : kind ? "#e8edfa" : "#b2c3d8";
      ctx.fillText(txt, 0, 0);
      ctx.restore();
      return true;
    }
    const [mx, my] = screen(localPoint([-6.244423, 106.79812]));
    if (mx > 0 && mx < W && my > 0 && my < H) {
      ctx.fillStyle = "#0d547f";
      ctx.strokeStyle = "#6fe3ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx, my, 8, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.font = "bold 10px body";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("M", mx, my);
      label("MRT Blok M", mx + 54, my, 0, 2) ||
        label("MRT Blok M", mx + 43, my + 20, 0, 2);
    }
    for (const [s, lat, lon] of marks)
      label(
        s,
        ...screen(localPoint([lat, lon])),
        0,
        s.startsWith("MRT") ? 2 : 1,
      );
    let names = new Set();
    for (let m of roads.sort((a, b) => widthBy[b.type] - widthBy[a.type])) {
      if (!m.name || names.has(m.name) || widthBy[m.type] < 4) continue;
      const pts = m.p.map((p) => screen(p)),
        text = m.name.replace(/^Jalan /, "Jl. ");
      for (let j = 1; j < pts.length; j++) {
        let [x, y] = pts[j - 1],
          [u, v] = pts[j],
          len = Math.hypot(u - x, v - y);
        if (len < text.length * 5.8) continue;
        let a = Math.atan2(v - y, u - x);
        if (Math.abs(a) > Math.PI / 2) a += Math.PI;
        if (
          label(
            text,
            clamp((x + u) / 2, 35, W - 35),
            clamp((y + v) / 2, 35, H - 35),
            a,
          )
        ) {
          names.add(m.name);
          break;
        }
      }
    }
    for (const m of roads) {
      if (names.has(m.name) || !m.name || widthBy[m.type] < 5) continue;
      let p = screen(m.p[0]),
        q = screen(m.p[m.p.length - 1]),
        dx = q[0] - p[0],
        dy = q[1] - p[1];
      if (Math.hypot(dx, dy) < 83) continue;
      let a = Math.atan2(dy, dx);
      if (Math.abs(a) > Math.PI / 2) a += Math.PI;
      if (
        label(
          m.name.replace(/^Jalan /, "Jl. "),
          p[0] + dx * 0.5,
          p[1] + dy * 0.5,
          a,
        )
      )
        names.add(m.name);
    }
    if (me) {
      let [x, y] = screen(me.p);
      ctx.beginPath();
      ctx.arc(x, y, Math.min(120, me.accuracy * scale), 0, 7);
      ctx.fillStyle = "#65adfa40";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, 7);
      ctx.fillStyle = "#1188ff";
      ctx.fill();
      ctx.strokeStyle = "white";
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    const ruler = dest("#ruler"),
      meters = [200, 100, 50, 20, 10, 5].find((m) => m * scale < 105) || 5;
    ruler.style.width = meters * scale + "px";
    if (ruler.textContent !== meters + " m") ruler.textContent = meters + " m";
  }
  function adjust(d, x = W / 2, y = H / 2) {
    if (!d) {
      offset = [0, 0];
      z = 1;
      invalidate();
      return;
    }
    const old = scale;
    z = clamp(z * (1 + d), 0.78, 5.5);
    project();
    offset[0] += (x - W / 2) * (1 / old - 1 / scale);
    offset[1] += ((y - H / 2) * (1 / old - 1 / scale)) / sy;
    invalidate();
  }
  canvas.onwheel = (e) => {
    e.preventDefault();
    adjust(e.deltaY > 0 ? -0.14 : 0.16, e.offsetX, e.offsetY);
  };
  canvas.onpointerdown = (e) => {
    pointer.set(e.pointerId, [e.offsetX, e.offsetY]);
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!pointer.has(e.pointerId)) return;
    let [a, b] = pointer.get(e.pointerId),
      x = e.offsetX,
      y = e.offsetY;
    pointer.set(e.pointerId, [x, y]);
    if (pointer.size === 1) {
      offset[0] -= (x - a) / scale;
      offset[1] -= (y - b) / scale / sy;
      invalidate();
    } else {
      let [u, v] = [...pointer].find(([k]) => k !== e.pointerId)[1];
      adjust(
        Math.hypot(x - u, y - v) / Math.max(5, Math.hypot(a - u, b - v)) - 1,
        (x + u) / 2,
        (y + v) / 2,
      );
    }
  };
  canvas.onlostpointercapture =
    canvas.onpointercancel =
    canvas.onpointerup =
      (e) => pointer.delete(e.pointerId);
  resize();
  return adjust;
}
