import type { ClaimTeamChallengeView } from "@kelana-ria/contracts";
import { useState } from "preact/hooks";

export type SendHighFive = (landmarkId: string) => Promise<boolean>;

export function HighFive({ team, landmarkId, send, disabled }: {
  team: ClaimTeamChallengeView; landmarkId: string; send: SendHighFive; disabled: boolean;
}) {
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle");
  const group = team.highFives?.find(item => item.landmarkId === landmarkId);
  const complete = group && group.count === group.total;
  return <div class="city-five" data-complete={complete || undefined}>
    <button type="button" disabled={disabled || group?.sent || state === "pending"} onClick={async () => {
      setState("pending");
      setState(await send(landmarkId) ? "idle" : "failed");
    }}>{group?.sent ? "Tos terkirim" : state === "pending" ? "Mengirim…" : group ? "Balas tos" : "Tos tim"}</button>
    <span role="status">{complete ? "★ Tim kompak!" : group ? group.count + "/" + group.total + " tos" : "Rayakan penemuan"}</span>
    {!group?.sent && state === "failed" && <span role="alert">Coba kirim lagi.</span>}
  </div>;
}
