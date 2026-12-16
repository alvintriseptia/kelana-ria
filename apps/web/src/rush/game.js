import { buildCity, venues } from "./board.js";
import { cards, routes } from "./challenges.js";
const $ = (id) => document.getElementById(id),
  main = $("main"),
  modal = $("confirm"),
  letters = "BLOKM";
let id = 0,
  stage = "home",
  end = 0,
  finish = null,
  n = 0,
  score = 0,
  targets = [],
  passengers = [],
  help = false,
  backAt = 0,
  chosen = [];
const shuffle = (a) => {
  let b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    let j = Math.floor(Math.random() * (i + 1));
    [b[j], b[i]] = [b[i], b[j]];
  }
  return b;
};
const clock = (ms) => {
  let s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};
function mark(i) {
  let glyph = [
    '<path d="M7 17Q23 11 40 24Q57 11 73 17V62Q56 57 40 70Q23 57 7 62Z" fill="#fffaf1"/><path d="M40 24V69M15 30L31 34M15 40L31 44M15 50L31 54M48 34L65 30M48 44L65 40M48 54L65 50"/>',
    '<circle cx="46" cy="35" r="29" fill="#103933"/><circle cx="46" cy="35" r="19" stroke="#ffdfbf"/><circle cx="46" cy="35" r="9" fill="#ffdfbf"/><path d="M6 24H55V73H6Z" fill="#fffaf1"/><circle cx="31" cy="41" r="6" fill="#ff906e"/><path d="M11 65L21 51L30 58L43 45L51 65Z" fill="#ff906e"/>',
    '<rect x="12" y="8" width="56" height="55" rx="11" fill="#fffaf1"/><path d="M19 21H61V43H19Z" fill="#9ecae9"/><path d="M40 21V43M26 15H54M19 64V70H27V64M53 64V70H61V64M34 55H46"/><circle cx="24" cy="53" r="3"/><circle cx="56" cy="53" r="3"/>',
  ][i];
  return (
    '<svg viewBox="0 0 80 80" aria-hidden="true" fill="none" stroke="#103933" stroke-width="3.3" stroke-linejoin="round" stroke-linecap="round">' +
    glyph +
    "</svg>"
  );
}
function render(s) {
  main.innerHTML = s;
  main.focus({ preventScroll: true });
  document.getElementById("mission").scrollTop = 0;
}
const header = (text) =>
  '<nav><span class="brand">Kelana Ria</span><span class="kicker" style="margin:0">' +
  text +
  "</span></nav>";
const btn = (label, act, cl = "wide") =>
  '<button class="' + cl + '" data-action="' + act + '">' + label + "</button>";
const skip = () => btn("Lokasi tidak bisa dipakai?", "cancel", "skip");
const bar = (label) =>
  '<div class="bar"><span>' +
  label +
  '</span><span id="clock" class="clock"></span></div>';
function timer(ms, fn) {
  end = Date.now() + ms;
  finish = fn;
  tick();
}
function tick() {
  if (!finish) return;
  const now = Date.now();
  if (now >= end) {
    const f = finish;
    finish = null;
    if (modal.open) modal.close();
    f();
    return;
  }
  if (stage === "peek" && now >= backAt) {
    answer();
  }
  if ($("clock")) $("clock").textContent = clock(end - now);
  if (stage === "peek" && $("peek"))
    $("peek").textContent = Math.ceil((backAt - now) / 1000);
}
setInterval(tick, 150);
document.addEventListener("visibilitychange", tick);
function start() {
  if (id === 0) words();
  if (id === 1) {
    n = 0;
    score = 0;
    targets = shuffle([1, 2, 3, 4, 5, 6]);
    round();
  }
  if (id === 2) study();
}
function words() {
  runStart = Date.now();
  stage = "words";
  render(
    bar("01 / Berburu kata") +
      '<h2>Blok M Terselip</h2><p>A mencari <b>B, O, M</b>. B mencari <b>L, K</b>. Tunjukkan dulu ke pasangan. Nomori papan baru mulai dari 1.</p><div class="heading"><span>Huruf</span><span>Kata pada papan</span><span>Papan</span></div>' +
      [...letters]
        .map(
          (l, j) =>
            '<div class="wordrow"><label class="letter" for="w' +
            j +
            '">' +
            l +
            '</label><input id="w' +
            j +
            '" placeholder="Kata untuk ' +
            l +
            '" autocomplete="off" maxlength="40" ><select id="p' +
            j +
            '" aria-label="Nomor papan untuk ' +
            l +
            '" ><option value="">—</option>' +
            [1, 2, 3, 4, 5]
              .map((k) => '<option value="' + k + '">' + k + "</option>")
              .join("") +
            "</select></div>",
        )
        .join("") +
      '<div id="info" role="status"></div><label class="check"><input type="checkbox" id="saw" >Kami berdua sudah melihat kelima kata di papan aslinya.</label><button class="wide" id="submit" data-action="sendWords" disabled>Kunci lima kata</button>' +
      skip(),
  );
  checkWords();
  timer(300000, () =>
    outcome(false, "Waktu lima menit habis sebelum kelima kata dikunci."),
  );
}
function checkWords() {
  let ws = [],
    ps = [],
    err = "";
  for (let i = 0; i < 5; i++) {
    let w = $("w" + i)
        .value.trim()
        .toUpperCase(),
      p = $("p" + i).value;
    if (w && !/^[A-Z]{3,}$/.test(w))
      err = "Gunakan satu kata, minimal tiga huruf.";
    else if (w === "BLOK") err = "Kata “Blok” tidak boleh dipakai.";
    else if (w && !w.includes(letters[i]))
      err = "Kata untuk " + letters[i] + " belum memuat huruf itu.";
    else if (w && ws.includes(w))
      err = "Pakai kata yang berbeda untuk setiap huruf.";
    if (w) ws.push(w);
    if (p) ps.push(p);
    if (p && ps.filter((x) => x === p).length > 2)
      err = "Maksimal dua kata dari papan yang sama.";
  }
  let ready = !err && ws.length === 5 && ps.length === 5 && $("saw").checked;
  $("info").className = err ? "error" : "muted";
  $("info").textContent =
    err ||
    "Lima kata berbeda, minimal tiga huruf per kata. Maksimal dua kata per papan. Hindari “Blok”.";
  $("submit").disabled = !ready;
  return ready;
}
function sendWords() {
  if (Date.now() >= end) {
    tick();
    return;
  }
  if (!checkWords()) return;
  let summary = [...letters]
    .map((l, i) => {
      let w = $("w" + i)
        .value.trim()
        .toUpperCase();
      return (
        '<div class="line"><span>' +
        w.replace(l, "<mark>" + l + "</mark>") +
        "</span><small>Papan " +
        $("p" + i).value +
        "</small></div>"
      );
    })
    .join("");
  outcome(
    true,
    "BLOK M terbaca dari lima kata. Sisa waktu " +
      clock(end - Date.now()) +
      ".",
    summary,
  );
}
function round() {
  stage = "handoff";
  finish = null;
  let actor = n % 2 ? "B" : "A";
  render(
    header("Ronde " + (n + 1) + " / 3") +
      '<div class="art">' +
      mark(1) +
      "</div><h2>Berikan HP ke " +
      actor +
      "</h2><p>Pemain " +
      (actor === "A" ? "B" : "A") +
      ', alihkan pandangan dulu. Hanya pemeraga yang boleh melihat nomor rahasia.</p><div class="note">Sudah benar <b>' +
      score +
      " dari 2</b>. Ingat, hitung enam sampul dari kiri ke kanan.</div>" +
      btn("Aku " + actor + " · Lihat nomor", "reveal") +
      skip(),
  );
}
function reveal() {
  stage = "secret";
  render(
    header("Rahasia / " + (n % 2 ? "B" : "A")) +
      '<div class="secret"><small>Tirukan sampul nomor</small><div class="big">' +
      targets[n] +
      "</div><b>Hitung dari kiri</b></div><p>Ingat nomornya. Sembunyikan layar ini, serahkan HP, lalu berpose. Waktu mulai saat tombol ditekan.</p>" +
      btn("Sembunyikan · Mulai 30 detik", "pose") +
      skip(),
  );
}
function pose() {
  runStart = Date.now();
  stage = "pose";
  render(
    bar("Ronde " + (n + 1) + " / 3") +
      "<h2>Giliran " +
      (n % 2 ? "A" : "B") +
      ' menebak</h2><p>Satu pose diam. Dilarang bicara, menunjuk, atau mengodekan nomor dan huruf. Pilih satu sampul dari kiri ke kanan.</p><div class="grid">' +
      [1, 2, 3, 4, 5, 6].map((k) => btn(k, "guess-" + k, "")).join("") +
      '</div><p class="muted">Pilihan langsung dikunci.</p>' +
      skip(),
  );
  timer(30000, () => guess(0));
}
function guess(k) {
  if (stage !== "pose") return;
  activeMs += Math.min(30000, Date.now() - runStart);
  if (Date.now() >= end) k = 0;
  finish = null;
  let a = targets[n],
    ok = a === k;
  score += Number(ok);
  n++;
  stage = "roundend";
  let msg =
    (k === 0 ? "Waktu habis. " : ok ? "Tepat! " : "Kamu memilih " + k + ". ") +
    "Sasarannya sampul " +
    a +
    ".";
  if (score === 2 || n - score === 2)
    outcome(
      score === 2,
      msg + " Total benar " + score + " dari " + n + " ronde.",
    );
  else
    render(
      header("Ronde " + n + " / 3") +
        '<div class="strip"><small>Benar ' +
        score +
        " dari 2</small><h1>" +
        (ok ? "Cocok!" : "Belum cocok") +
        "</h1><p>" +
        msg +
        "</p></div>" +
        btn("Tukar peran", "round") +
        skip(),
    );
}
function groups() {
  return (
    '<div class="note">' +
    ["A", "B"]
      .map(
        (p, k) =>
          '<div style="margin:5px 0"><b>Pemain ' +
          p +
          "</b><br>" +
          routes
            .slice(k * 3, k * 3 + 3)
            .map((r) => r[0])
            .join(" · ") +
          "</div>",
      )
      .join("") +
    "</div>"
  );
}
function study() {
  stage = "study";
  help = false;
  chosen = [];
  let a = shuffle([0, 1, 2]),
    b = shuffle([3, 4, 5]),
    c = shuffle(a.slice(1).concat(b.slice(1)));
  passengers = shuffle([a[0], b[0], c[0]]).concat([c[1]]);
  render(
    bar("03 / Hafalkan") +
      "<h2>Ingat kode dan jalur</h2>" +
      groups() +
      '<p>Perhatikan penanda keberangkatan. Hafalkan kode rute bus dan nomor jalur untuk setiap tujuanmu. Jangan membuat catatan atau mengambil foto.</p><p class="muted">Begitu selesai, berpaling dari petunjuk dan tekan tombol untuk mulai menjawab. Waktu jawab otomatis dimulai saat waktu hafalan habis.</p>' +
      btn("Sudah berpaling · Mulai menjawab", "beginAnswers") +
      skip(),
  );
  timer(90000, beginAnswers);
}
function beginAnswers() {
  runStart = Date.now();
  stage = "answer";
  answer();
  timer(60000, grade);
}
function answer() {
  stage = "answer";
  let need = help ? 4 : 3;
  render(
    bar("03 / Jawab bersama") +
      "<h2>" +
      ["", "", "", "Tiga", "Empat"][need] +
      ' penumpang</h2><p>Berpaling dari petunjuk. Cocokkan tujuan dengan kode bus dan nomor jalur.</p><div class="route"><small>Tujuan</small><small>Bus</small><small>Jalur</small></div>' +
      passengers
        .slice(0, need)
        .map(
          (idx, i) =>
            '<div class="route"><b>' +
            routes[idx][0] +
            "</b>" +
            [routes.map((x) => x[1]).sort(), [1, 2, 3, 4, 5, 6]]
              .map(
                (opts, j) =>
                  '<select aria-label="' +
                  (j ? "Jalur " : "Rute ") +
                  routes[idx][0] +
                  '" id="q' +
                  i +
                  j +
                  '" ><option value="">—</option>' +
                  opts
                    .map(
                      (o) =>
                        '<option value="' +
                        o +
                        '" ' +
                        (chosen[i]?.[j] == o ? "selected" : "") +
                        ">" +
                        (j ? "Jalur " : "") +
                        o +
                        "</option>",
                    )
                    .join("") +
                  "</select>",
              )
              .join("") +
            "</div>",
        )
        .join("") +
      '<button class="wide" id="submit" data-action="grade">Kunci jawaban</button>' +
      (help
        ? '<p class="muted">Kesempatan melihat ulang sudah dipakai.</p>'
        : btn("Lihat lagi 10 detik · +1 penumpang", "peek", "alt") +
          '<p class="muted">Waktu jawab tetap berjalan jika kalian melihat lagi.</p>') +
      skip(),
  );
  saveChoice();
  if ($("clock")) $("clock").textContent = clock(end - Date.now());
}
function saveChoice() {
  chosen = passengers
    .slice(0, help ? 4 : 3)
    .map((_, i) => [$("q" + i + "0").value, $("q" + i + "1").value]);
  $("submit").disabled = !chosen.every((p) => p.every(Boolean));
}
function peek() {
  if (help || stage !== "answer") return;
  saveChoice();
  help = true;
  backAt = Math.min(end, Date.now() + 10000);
  stage = "peek";
  render(
    bar("Lihat ulang") +
      '<div class="secret"><small>Detik untuk melihat lagi</small><div id="peek" class="big">10</div></div><p>Penumpang keempat menuju <b>' +
      routes[passengers[3]][0] +
      "</b>. Setelah waktu ini habis, kembali berpaling.</p>" +
      btn("Sudah berpaling · Lanjut", "answer") +
      skip(),
  );
  tick();
}
function grade() {
  if (!["answer", "peek"].includes(stage)) return;
  let correct = 0,
    total = help ? 4 : 3;
  let review = passengers
    .slice(0, total)
    .map((ix, i) => {
      let r = routes[ix],
        a = chosen[i] || [],
        yes = r[1] === a[0] && String(r[2]) === a[1];
      correct += Number(yes);
      return (
        '<div class="line"><div><b>' +
        r[0] +
        '</b><br><span class="muted">' +
        (yes ? "Benar" : "Jawabanmu " + (a[0] || "—") + " / " + (a[1] || "—")) +
        '</span></div><span class="code">' +
        r[1] +
        " · Jalur " +
        r[2] +
        "</span></div>"
      );
    })
    .join("");
  outcome(
    correct === total,
    correct +
      " dari " +
      total +
      " penumpang mendapat kode dan jalur yang benar.",
    review +
      '<p class="muted">Kunci untuk uji main, 15 Desember 2026. Untuk perjalanan, ikuti petunjuk resmi di lokasi.</p>',
  );
}

const intro = $("screen"),
  panel = $("panel"),
  overlay = $("overlay"),
  play = $("play"),
  mission = $("mission"),
  town = $("city"),
  teams = ["Hijau", "Kuning"],
  colors = ["#53efbe", "#ffda49"],
  places = ["Taman Literasi", "Blok M Square", "Terminal"],
  key = "kelana.blokM.game.3";
let game,
  adjust,
  boost = false,
  sound = true,
  ac,
  settled = false;
try {
  game = restoreMatch();
  sound = localStorage.getItem(key + "s") !== "0";
} catch {}
const save = () => {
  try {
    localStorage.setItem(key, JSON.stringify(game));
  } catch {}
};
function tone(notes = [500], length = 0.1) {
  if (!sound) return;
  try {
    ac ??= new AudioContext();
    if (ac.state === "suspended") ac.resume();
    notes.forEach((f, i) => {
      let os = ac.createOscillator(),
        g = ac.createGain(),
        t = ac.currentTime + i * 0.105;
      os.type = "triangle";
      os.frequency.value = f;
      os.connect(g);
      g.connect(ac.destination);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.1, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + length);
      os.start(t);
      os.stop(t + length + 0.03);
    });
  } catch {}
}
document.addEventListener("click", (e) => {
  if (e.target.closest("button")) tone([490], 0.07);
});
function icon() {
  $("audio").innerHTML =
    '<svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9H7L12 5V19L7 15H3Z"/><path d="' +
    (sound
      ? "M16 8Q20 12 16 16 M19 5Q26 12 19 19"
      : "M16 9L22 15 M22 9L16 15") +
    '"/></svg>';
  $("audio").setAttribute("aria-pressed", sound);
}
function audioToggle() {
  sound = !sound;
  icon();
  try {
    localStorage.setItem(key + "s", sound ? "1" : "0");
  } catch {}
}
let returnFocus;
function lockBackground(lock) {
  for (const el of [document.querySelector("header"), intro, play])
    el.inert = lock;
}
function pop(label, title, body, closable = true) {
  if (overlay.hidden) returnFocus = document.activeElement;
  lockBackground(true);
  panel.innerHTML =
    (closable ? btn("×", "shut", "round") : "") +
    "<small>" +
    label +
    "</small><h2>" +
    title +
    "</h2>" +
    body;
  overlay.hidden = false;
  overlay.scrollTop = 0;
  panel.setAttribute("aria-label", title);
  panel.focus({ preventScroll: true });
}
function shut() {
  overlay.hidden = true;
  lockBackground(false);
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}
function menu() {
  shut();
  play.hidden = true;
  intro.hidden = false;
  $("splash").hidden = false;
  document.body.classList.remove("board");
  intro.innerHTML =
    '<div class="tag"><svg width="16" height="18" viewBox="0 0 16 18"><path fill="white" fill-rule="evenodd" d="M8 18Q1 10 1 7A7 7 0 1 1 15 7Q15 10 8 18M8 4a3 3 0 1 0 .01 6A3 3 0 1 0 8 4"/></svg>Blok M &nbsp; / &nbsp; Jakarta</div><div class="title"><h1>Claim the<span>City</span></h1></div><p class="subtitle">Jelajahi Blok M. Taklukkan tantangan.<br>Rebut wilayah bersama temanmu.</p>' +
    btn(
      (game ? "Lanjut main" : "Mulai main") +
        '<svg width="34" height="24" fill="none" stroke="currentColor" stroke-width="4"><path d="M1 12H30M19 2L30 12L19 22"/></svg>',
      game ? "board" : "choose",
      "cta",
    ) +
    (game ? btn("Mulai permainan baru", "choose", "skip") : "") +
    '<small class="footer">2–4 pemain &nbsp; / &nbsp; 1 HP &nbsp; / &nbsp; Main di lokasi</small>';
}
function choose() {
  pop(
    "Blok M  /  Main lokal",
    "Pilih mode",
    '<button class="mode" data-action="duel"><em>2v2</em><span><strong>Rebut wilayah</strong>Dua tim bergantian. Pasang rekor, lalu kalahkan rekor lawan untuk merebut wilayahnya.</span></button><button class="mode" data-action="duo"><em>2P</em><span><strong>Jelajah bareng</strong>Satu tim, tiga lokasi. Kerja sama untuk meraih skor sempurna.</span></button><p class="muted">Main langsung di Blok M dengan satu HP. Pilih lokasi sesuai rute kalian.' +
      (game ? " Mode baru mengganti progres saat ini." : "") +
      "</p>",
  );
}
function helpMe() {
  pop(
    "Panduan  /  Blok M",
    "Cara main",
    '<ol class="steps"><li>Datangi lokasi bersama temanmu. Geser peta, cubit untuk memperbesar, lalu ketuk lokasi. Ketuk ikon bidik untuk melihat posisimu sekali. Lokasi tidak disimpan.</li><li>Setiap tim punya tiga giliran. Satu lokasi hanya bisa dicoba sekali per tim. Gunakan Poin Ganda sekali sebelum check-in.</li><li>Selesaikan tantangan untuk mendapat 1 poin atau 2 dengan Poin Ganda. Rebut wilayah lawan dengan mengalahkan rekornya. Nilai lama hilang. Jika hasil sama persis, pemilik bertahan. Poin Ganda hangus jika percobaan gagal.</li><li>Skor tertinggi menang. Jika seri, jumlah wilayah menentukan. Jika masih sama, hasilnya imbang.</li></ol><p class="muted">Dalam mode berdua, kumpulkan empat poin untuk hasil sempurna. Check-in berdasarkan kejujuran. Jika tempat tutup, pilih lokasi lain atau sepakati untuk melewati giliran.</p>' +
      btn("Mengerti", "shut"),
  );
}
function fresh(count) {
  game = {
    count,
    turn: 0,
    owners: [-1, -1, -1],
    values: [0, 0, 0],
    records: [null, null, null],
    spent: [false, false],
    log: [],
  };
  save();
  board();
  handoff();
}
const side = () => game.turn % game.count,
  done = () => game.turn >= game.count * 3,
  used = (i) => game.log.some((l) => l.side === side() && l.id === i),
  points = (k) =>
    game.owners.reduce((s, g, i) => s + (g === k ? game.values[i] : 0), 0),
  team = (k) => (game.count === 1 ? "Kalian" : "Tim " + teams[k]);
function handoff() {
  let k = side();
  pop(
    "Giliran " + (game.turn + 1) + " / " + game.count * 3,
    team(k),
    "<p>" +
      (game.count === 2 ? "Serahkan HP ke " + team(k) + ". " : "") +
      'Tentukan siapa pemain A dan B. Geser peta untuk menjelajah. Cubit untuk memperbesar. Kalian bebas memilih lokasi yang belum dicoba tim ini.</p><div class="note">' +
      (game.spent[k]
        ? "Poin Ganda sudah terpakai."
        : "Poin Ganda masih tersedia. Pilih waktu yang tepat untuk memakainya.") +
      "</div>" +
      btn("Lihat kota", "shut"),
  );
}
function board() {
  shut();
  mission.hidden = true;
  intro.hidden = true;
  play.hidden = false;
  $("splash").hidden = true;
  document.body.classList.add("board");
  if (!adjust) {
    adjust = buildCity(town, (i) => colors[game.owners[i]]);
    town.insertAdjacentHTML(
      "beforeend",
      '<div class="zoom">' +
        btn("−", "zoomOut", "round") +
        btn("↺", "resetMap", "round") +
        btn("+", "zoomIn", "round") +
        "</div>",
    );
  }
  let scoreBox = (k) =>
    '<div class="score ' +
    (side() === k && !done() ? "active" : "") +
    '" style="--team:' +
    colors[k] +
    '"><div><b>' +
    team(k) +
    "</b><small>" +
    (game.spent[k] ? "×2 habis" : "×2 tersedia") +
    "</small></div><strong>" +
    points(k) +
    "</strong></div>";
  $("hud").innerHTML =
    scoreBox(0) +
    '<div class="turn"><small>Ronde</small><b>' +
    Math.min(3, Math.floor(game.turn / game.count) + 1) +
    " / 3</b></div>" +
    (game.count === 2 ? scoreBox(1) : "");
  places.forEach((name, i) => {
    let el = $("pin" + i);
    if (!el) {
      el = document.createElement("button");
      el.className = "pin";
      el.id = "pin" + i;
      el.onclick = () => locationInfo(i);
      town.append(el);
    }
    let k = game.owners[i];
    el.style.setProperty("--team", colors[k] || "#fff");
    el.innerHTML =
      "<small>" +
      (k >= 0
        ? teams[k] + " +" + game.values[i]
        : used(i)
          ? "Dicoba"
          : "0" + (i + 1)) +
      "</small>" +
      name;
  });
  $("deck").innerHTML = places
    .map(
      (v, i) =>
        '<button style="--owner:' +
        (colors[game.owners[i]] || "#fff") +
        '" data-action="place-' +
        i +
        '">' +
        sceneArt(i) +
        "<b>" +
        v +
        "</b><small>" +
        (game.owners[i] !== -1
          ? teams[game.owners[i]] + " +" + game.values[i]
          : used(i)
            ? "Dicoba"
            : "Bebas") +
        "</small></button>",
    )
    .join("");
  $("status").innerHTML =
    '<div><small style="color:' +
    colors[side()] +
    '">' +
    (done() ? "Permainan selesai" : team(side()) + " • Pilih lokasi") +
    "</small><h3>Blok M &nbsp; / &nbsp; Jakarta</h3></div>" +
    btn(
      done() ? "Hasil" : "Riwayat",
      done() ? "finale" : "historyPanel",
      "alt",
    );
  if (done()) finale();
}
function historyPanel() {
  pop("Blok M", "Riwayat", logs() + btn("Lewati giliran", "skipTurn", "alt"));
}
function logs() {
  return (
    game.log
      .map(
        (l) =>
          '<div class="line"><span style="color:' +
          colors[l.side] +
          '">' +
          teams[l.side] +
          "</span><span>" +
          (places[l.id] || "Lewat") +
          "</span><b>" +
          (l.ok ? "+" + l.value : "—") +
          "</b></div>",
      )
      .join("") || "<p>Belum ada tantangan yang dimainkan.</p>"
  );
}
function skipTurn() {
  pop(
    "Konfirmasi",
    "Lewati giliran?",
    "<p>Tim ini mendapat nol poin untuk giliran ini. Gunakan jika lokasi tersisa tidak bisa diakses.</p>" +
      btn("Ya, lewati", "pass") +
      btn("Kembali", "shut", "alt"),
  );
}
function pass() {
  game.log.push({ id: -1, side: side(), ok: false });
  game.turn++;
  save();
  board();
  if (!done()) handoff();
}
function locationInfo(i) {
  if (done()) {
    finale();
    return;
  }
  id = i;
  boost = false;
  let c = cards[i],
    k = side(),
    owner = game.owners[i];
  pop(
    "0" + (i + 1) + " / " + c.genre + " • " + c.time,
    c.title,
    sceneArt(i) +
      '<div class="row"><div><b>' +
      c.loc +
      '</b><p class="muted">' +
      c.spot +
      '</p></div><div style="min-width:72px">' +
      mark(i) +
      '</div></div><a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=' +
      encodeURIComponent(venues[i].join(",")) +
      '">Rute jalan kaki ↗</a><div class="note">' +
      c.hook +
      '</div><p class="muted">' +
      (owner === -1
        ? "Wilayah bebas."
        : team(owner) +
          " menguasai wilayah ini dengan " +
          game.values[i] +
          " poin. Rekor " +
          performanceString(i, game.records[i]) +
          ".") +
      '</p><div class="muted">' +
      objectives[i] +
      "</div>" +
      (used(i)
        ? "<p>Tim ini sudah mencoba lokasi ini.</p>" + btn("Kembali", "shut")
        : (!game.spent[k]
            ? '<label class="check"><input type="checkbox" id="double">Aktifkan Poin Ganda ×2</label>'
            : "") +
          btn("Check-in & lihat aturan", "brief") +
          '<div class="muted" style="text-align:center;margin-top:15px">Pastikan kalian sudah di lokasi.</div>'),
  );
}
function brief() {
  let c = cards[id];
  activeMs = 0;
  shut();
  mission.hidden = false;
  lockBackground(true);
  settled = false;
  document.documentElement.style.setProperty("--accent", c.color);
  render(
    sceneArt(id) +
      "<small>" +
      team(side()) +
      " / " +
      (boost ? "2" : "1") +
      ' poin</small><h2 style="margin-top:10px">' +
      c.title +
      '</h2><ol class="steps">' +
      c.rules.map((s) => "<li>" + s + "</li>").join("") +
      "</ol>" +
      (id === 2 ? groups() : "") +
      '<div class="win"><small>Syarat menang</small>' +
      c.win +
      '</div><p class="muted">' +
      c.guard +
      "</p>" +
      btn(
        ["Mulai 5 menit", "Enam sampul siap", "Mulai 90 detik"][id],
        "start",
      ) +
      btn("Kembali ke peta", "board", "skip"),
  );
}
function abortPlay() {
  modal.close();
  finish = null;
  stage = "idle";
  if (settled) {
    game = before;
    save();
  }
  board();
}
let before,
  runStart = 0,
  activeMs = 0;

function performanceString(i, r) {
  let what =
    i === 0
      ? r.quality + " papan"
      : i === 1
        ? 4 - r.quality + " ronde"
        : r.quality
          ? "Tanpa intip"
          : "Pakai intip";
  return what + " • " + (r.time / 1000).toFixed(1) + " dtk";
}
const objectives = [
  "Gunakan lebih banyak papan untuk menang. Jika sama, waktu tercepat menang. Berjalanlah dengan tenang.",
  "Menang dalam dua ronde lebih baik daripada tiga. Jika sama, total waktu menebak terpendek menang.",
  "Tanpa mengintip lebih baik. Jika sama, waktu jawab tercepat menang.",
];
function sceneArt(i) {
  return (
    '<div class="sceneArt" style="background-position:center ' +
    [0, 50, 100][i] +
    '%"></div>'
  );
}

function outcome(ok, text, extra = "") {
  if (settled) return;
  settled = true;
  before = JSON.parse(JSON.stringify(game));
  stage = "end";
  finish = null;
  if (modal.open) modal.close();
  let k = side(),
    value = boost ? 2 : 1,
    old = game.owners[id],
    best = game.records[id];
  const run = {
    quality:
      id === 0
        ? new Set([...letters].map((_, i) => $("p" + i)?.value)).size
        : id === 1
          ? 4 - n
          : Number(!help),
    time: Math.round((id === 1 ? activeMs : Date.now() - runStart) / 100) * 100,
  };
  const passed = ok;
  if (ok && best)
    ok =
      run.quality > best.quality ||
      (run.quality === best.quality && run.time < best.time);
  if (passed)
    text +=
      " Hasil " +
      performanceString(id, run) +
      "." +
      (best ? " Rekor lawan " + performanceString(id, best) + "." : "");
  if (ok) game.records[id] = run;
  game.log.push({ side: k, id, value, ok });
  if (boost) game.spent[k] = true;
  if (ok) {
    game.owners[id] = k;
    game.values[id] = value;
  }
  game.turn++;
  save();
  render(
    "<small>" +
      team(k) +
      " / " +
      places[id] +
      '</small><h2 style="color:' +
      colors[k] +
      ';margin-top:14px">' +
      (ok
        ? (old === -1 ? "Wilayah dikuasai!" : "Berhasil direbut!") +
          " +" +
          value
        : passed
          ? "Lawan bertahan"
          : "Belum berhasil") +
      "</h2><p>" +
      text +
      "</p>" +
      extra +
      '<div class="note">' +
      (ok
        ? team(k) + " kini punya " + points(k) + " poin."
        : "Kepemilikan wilayah tetap.") +
      "</div>" +
      btn(done() ? "Hasil akhir" : "Lanjut", "next") +
      (id === 2 ? btn("Petunjuk berbeda? Batalkan", "cancel", "skip") : ""),
  );
  if (ok) celebrate();
  else tone([280, 190], 0.24);
}
function next() {
  board();
  if (!done() && game.count > 1) handoff();
}
function celebrate() {
  tone([440, 554, 659, 880], 0.28);
  let d = document.createElement("div");
  d.className = "confetti";
  d.innerHTML = Array.from(
    { length: 70 },
    (_, i) =>
      '<i style="left:' +
      Math.random() * 100 +
      "%;background:" +
      [...colors, "#ff734f", "#79cbff"][i % 4] +
      ";animation-delay:" +
      Math.random() * 0.7 +
      's"></i>',
  ).join("");
  document.body.append(d);
  setTimeout(() => d.remove(), 3600);
}
function finale() {
  let diff =
    points(0) - points(1) ||
    game.owners.filter((k) => k === 0).length -
      game.owners.filter((k) => k === 1).length;
  pop(
    "Hasil akhir • Blok M",
    game.count === 1
      ? points(0) === 4
        ? "Sempurna!"
        : "Jelajah selesai"
      : diff
        ? team(diff > 0 ? 0 : 1) + " menang!"
        : "Imbang!",
    "<h2>" +
      points(0) +
      (game.count === 2 ? " — " + points(1) : " / 4 poin") +
      "</h2>" +
      logs() +
      btn("Main lagi", "choose") +
      btn("Lihat kota", "shut", "alt"),
  );
  celebrate();
}
$("dust").innerHTML = Array.from(
  { length: 33 },
  () =>
    '<i style="left:' +
    Math.random() * 95 +
    "%;top:" +
    Math.random() * 100 +
    "%;animation-delay:-" +
    Math.random() * 10 +
    's"></i>',
).join("");

// Local pass-and-play saves are independent of authenticated room seats.
function restoreMatch() {
  const data = JSON.parse(localStorage.getItem(key));
  if (
    !data ||
    ![1, 2].includes(data.count) ||
    !Number.isInteger(data.turn) ||
    data.turn < 0 ||
    data.turn > data.count * 3
  )
    return null;
  if (
    ![data.owners, data.values, data.records].every(
      (a) => Array.isArray(a) && a.length === 3,
    )
  )
    return null;
  if (
    !Array.isArray(data.spent) ||
    !Array.isArray(data.log) ||
    data.log.length !== data.turn
  )
    return null;
  if (
    !data.log.every(
      (l) =>
        l &&
        [0, 1].includes(l.side) &&
        [-1, 0, 1, 2].includes(l.id) &&
        (!l.ok || [1, 2].includes(l.value)),
    )
  )
    return null;
  if (
    !data.owners.every(
      (k, i) =>
        [-1, 0, 1].includes(k) &&
        [0, 1, 2].includes(data.values[i]) &&
        (k === -1
          ? !data.records[i]
          : Number.isFinite(data.records[i]?.time) &&
            Number.isFinite(data.records[i]?.quality)),
    )
  )
    return null;
  return data;
}

// Bind explicit actions instead of executing template strings under the app's CSP.
const actions = {
  menu,
  audioToggle,
  helpMe,
  abortPlay,
  shut,
  choose,
  board,
  finale,
  historyPanel,
  skipTurn,
  pass,
  brief,
  start,
  next,
  sendWords,
  reveal,
  pose,
  round,
  beginAnswers,
  answer,
  grade,
  peek,
  cancel: () => modal.showModal(),
  resume: () => modal.close(),
  duel: () => fresh(2),
  duo: () => fresh(1),
  zoomIn: () => adjust(0.16),
  zoomOut: () => adjust(-0.16),
  resetMap: () => adjust(0),
};
document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const { action } = button.dataset;
  if (action.startsWith("place-")) locationInfo(Number(action.slice(6)));
  else if (action.startsWith("guess-")) guess(Number(action.slice(6)));
  else if (Object.hasOwn(actions, action)) actions[action]();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !overlay.hidden) shut();
});
main.addEventListener("input", () => {
  if (stage === "words") checkWords();
});
main.addEventListener("change", () => {
  if (stage === "words") checkWords();
  if (stage === "answer") saveChoice();
});
panel.addEventListener("change", (event) => {
  if (event.target.id === "double") boost = event.target.checked;
});
icon();
menu();
