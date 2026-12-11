import type { ClaimTeamChallengeView } from "@kelana-ria/contracts";
import { useState } from "preact/hooks";
import { CityChant } from "./CityChant";
import { cityArt, cityScene } from "./city-art";

export function CityPassport({ team, packId, name }: {
  team: ClaimTeamChallengeView; packId: string; name: (id: string) => string;
}) {
  const [place, open] = useState("");
  const found = team.discoveries.find(item => item.landmarkId === place);
  const chant = team.chants?.find(item => item.landmarkId === place);
  const scene = cityScene(packId, place);
  const owner = team.landmarks.find(item => item.id === place)?.ownership;
  const held = owner && "ownerTeamId" in owner && owner.ownerTeamId === team.teamId;
  return <>
    <p>{team.discoveries.length} dari {team.landmarks.length} landmark ditemukan timmu di ronde ini.</p>
    {team.discoveries.length > 0 && <div class="city-stamps">
      {team.discoveries.map(({ landmarkId }, i) => <button key={landmarkId} class="secondary" aria-pressed={landmarkId === place}
        onClick={() => open(landmarkId === place ? "" : landmarkId)}>
        <span><img src={cityArt(name(landmarkId))} alt="" />#{i + 1}</span>
        {name(landmarkId)}
      </button>)}
    </div>}
    {found && <article class="city-memory">
      {scene && <img class="city-print" src={scene} alt="" />}
      <h3>{name(place)}</h3>
      <p>{new Date(found.discoveredAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" })} WIB</p>
      <strong>{held ? "Dikuasai saat ronde berakhir" : "Penemuan tercatat"}</strong>
      {found.learningExplanation && <p>{found.learningExplanation}</p>}
      {chant && <CityChant key={place} chant={chant} landmarkId={place} />}
    </article>}
  </>;
}
