import type { ClaimTabletopMap, ClaimTeamHistoryEvent, ClaimTeamMatchResult } from "@kelana-ria/contracts";
import { useEffect, useMemo, useState } from "preact/hooks";
import { cityArt } from "./city-art";
import { cityAwards, cityLayout, cityTimeline } from "./city-replay";

function clock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export function CityReplay({ map, events, result, teamName, colors, firstClaim }: {
  map: ClaimTabletopMap; events: ClaimTeamHistoryEvent[]; result: ClaimTeamMatchResult;
  teamName: (id: string) => string; colors: Map<string, string>; firstClaim: boolean;
}) {
  const moments = useMemo(() => cityTimeline(events), [events]);
  const layout = useMemo(() => cityLayout(map), [map]);
  const awards = useMemo(() => cityAwards(moments, result), [moments, result]);
  const [cursor, seek] = useState(0);
  const [playing, play] = useState(false);
  const [filter, focus] = useState("");
  const [selected, inspect] = useState("");
  const steps = useMemo(() => moments.flatMap((moment, i) =>
    !filter || moment.teamId === filter || moment.previous === filter ? [i] : []), [moments, filter]);
  const index = steps[cursor] ?? -1;
  const current = moments[index];
  const last = cursor >= steps.length - 1;
  useEffect(() => {
    if (!playing || last) return;
    const timer = setTimeout(() => {
      if (document.hidden) play(false);
      else {
        seek(cursor + 1);
        if (cursor + 2 >= steps.length) play(false);
      }
    }, Math.max(360, Math.min(1600, 30000 / steps.length)));
    return () => clearTimeout(timer);
  }, [playing, cursor, steps]);

  const owners = new Map<string, string>();
  const locks = new Set<string>();
  for (let i = 0; i <= index; i++) {
    const m = moments[i];
    if (m.place && m.kind === "claim") {
      owners.set(m.place, m.teamId);
      if (firstClaim) locks.add(m.place);
    }
    if (m.place && m.kind === "lock") locks.add(m.place);
  }
  const teams = [...colors.keys()];
  const highlight = selected || current?.place;
  const points = [...layout].sort((a, b) => Number(a.id === highlight) - Number(b.id === highlight));
  const place = (id: string) => layout.find(point => point.id === id)?.name ?? "Landmark";
  const jump = (n: number) => { play(false); seek(n); inspect(""); };
  const select = (id: string) => { play(false); inspect(id); };
  const describe = (i: number) => {
    const m = moments[i];
    return [teamName(m.teamId), m.action, m.place && place(m.place), m.previous && "dari " + teamName(m.previous)].filter(Boolean).join(" ");
  };
  return <>
    <label>Ikuti tim
      <select value={filter} onChange={e => { focus(e.currentTarget.value); jump(0); }}>
        <option value="">Semua tim</option>
        {teams.map((id, i) => <option key={id} value={id}>{i + 1} · {teamName(id)}</option>)}
      </select>
    </label>
    {current ? <>
      <div class="city-board">
        <svg viewBox="0 0 320 208" role="img" aria-label="Peta skematis kepemilikan. Nomor menunjukkan tim, kotak berarti terkunci.">
          {points.map(point => {
            const owner = owners.get(point.id);
            const active = point.id === highlight;
            const locked = locks.has(point.id);
            return <g key={point.id} transform={`translate(${point.x} ${point.y})`} onClick={() => select(point.id)}>
              <title>{point.name} · {owner ? teamName(owner) : "Belum dikuasai"}</title>
              {active && <circle r="18" fill="none" stroke="#f8cc6a" stroke-width="3" />}
              <rect x="-12" y="-12" width="24" height="24" rx={locked ? 3 : 12}
                fill={owner ? colors.get(owner) : "#fcf4de"} stroke="#fff9e8" stroke-width={owner ? 2 : 1} />
              {owner ? <text fill="#fff" text-anchor="middle" y="4.5" font-size="13" font-weight="800">{teams.indexOf(owner) + 1}</text>
                : <image href={cityArt(point.name)} x="-10" y="-10" width="20" height="20" />}
            </g>;
          })}
        </svg>
        {selected && <div class="city-inspect">
          <strong>{place(selected)}</strong> · {owners.has(selected) ? teamName(owners.get(selected)!) : "Belum dikuasai"}
        </div>}
        <div class="city-callout" aria-live={playing ? "off" : "polite"}>
          <b>{clock(current.time)}</b> {describe(index)}
        </div>
      </div>
      <div class="city-legend">{teams.map((id, i) => <span key={id}>
        <b style={{ background: colors.get(id) }}>{i + 1}</b> {teamName(id)}
      </span>)}</div>
      <input type="range" min={0} max={steps.length - 1} value={cursor} aria-label="Momen pertandingan"
        aria-valuetext={`${cursor + 1} dari ${steps.length}`} disabled={steps.length === 1}
        onInput={e => jump(e.currentTarget.valueAsNumber)} />
      <div class="city-transport">
        <button class="secondary" disabled={!cursor} onClick={() => jump(cursor - 1)} aria-label="Sebelumnya">‹</button>
        <button class="primary" disabled={steps.length < 2} onClick={() => {
          if (last) seek(0);
          inspect(""); play(!playing);
        }}>{playing ? "Jeda" : last ? "Ulangi" : "Putar"} · {cursor + 1}/{steps.length}</button>
        <button class="secondary" disabled={last} onClick={() => jump(cursor + 1)} aria-label="Berikutnya">›</button>
      </div>
      <p>Peta skematis · Kotak menandai kunci permanen. Waktu sejak mulai.</p>
      <label>Riwayat landmark
        <select value={selected} onChange={e => select(e.currentTarget.value)}>
          <option value="">Pilih landmark</option>
          {layout.map(point => <option key={point.id} value={point.id}>{point.name}</option>)}
        </select>
      </label>
      {selected && <div class="city-stops">
        <strong>{place(selected)} · {owners.has(selected) ? teamName(owners.get(selected)!) : "Belum dikuasai"} pada {clock(current.time)}</strong>
        {moments.some(m => m.place === selected) ? moments.map((m, i) => m.place === selected &&
          <button class="secondary" key={i} onClick={() => { focus(""); jump(i); }}>
            {clock(m.time)} · {describe(i)}
          </button>) : <p>Belum ada momen di sini.</p>}
      </div>}
    </> : <p>Belum ada momen untuk pilihan ini.</p>}
    {awards.length > 0 && <section class="city-awards"><h3>Penghargaan ronde</h3>
      {awards.map(a => <div key={a.title}>
        <strong>{a.title}</strong><span>{a.highest} {a.unit}</span>
        <p>{a.teams.map(teamName).join(" · ")}</p>
      </div>)}
    </section>}
  </>;
}
