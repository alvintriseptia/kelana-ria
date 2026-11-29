import type { FieldTestSafety } from "@kelana-ria/contracts";
import "./field-room-safety.css";

export function FieldRoomSafety({ plan }: { plan: FieldTestSafety }) {
  return (
    <details class="field-room-safety">
      <summary>Rencana lapangan</summary>
      <dl>
        <dt>Kontak penyelenggara</dt><dd>{plan.organizerContact}</dd>
        <dt>Rencana cuaca atau penutupan</dt><dd>{plan.weatherPlan}</dd>
        <dt>Cara berhenti atau keluar</dt><dd>{plan.stopPlan}</dd>
      </dl>
    </details>
  );
}
