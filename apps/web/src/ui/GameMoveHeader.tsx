import type { ComponentChildren } from "preact";

export function GameMoveHeader({ title, context, symbol, id, tabIndex, heading = "h2", action }: {
  title: string;
  context?: ComponentChildren;
  symbol: string;
  id?: string;
  tabIndex?: number;
  heading?: "h2" | "h3";
  action?: ComponentChildren;
}) {
  const Heading = heading;
  return (
    <header class="play-move-header">
      <span aria-hidden="true" class="play-move-symbol">{symbol}</span>
      <div class="play-move-copy">
        {context && <p>{context}</p>}
        <Heading id={id} tabIndex={tabIndex}>{title}</Heading>
      </div>
      {action}
    </header>
  );
}
