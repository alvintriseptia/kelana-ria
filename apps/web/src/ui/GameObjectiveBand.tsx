import type { ComponentChildren } from "preact";

export function GameObjectiveBand({ context, objective, children }: {
  context?: ComponentChildren;
  objective: string;
  children?: ComponentChildren;
}) {
  return (
    <section class="play-objective" aria-label="Tujuan ronde">
      <div class="play-objective-copy">
        {context && <span class="play-objective-context">{context}</span>}
        <p>{objective}</p>
      </div>
      {children}
    </section>
  );
}
