import type { ComponentChildren } from "preact";

export function PageHeader({ title, id, actions }: {
  title: string;
  id?: string;
  actions?: ComponentChildren;
}) {
  return <header class="page-header">
    <h1 class="page-title" id={id} tabIndex={-1}>{title}</h1>
    {actions && <div class="page-header-actions">{actions}</div>}
  </header>;
}
