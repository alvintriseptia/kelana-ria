import type { RulebookValidationIssue } from "@kelana-ria/contracts";

export function studioRuleTarget(container: ParentNode, path: string): HTMLElement | undefined {
  let target: HTMLElement | undefined;
  let matchedLength = 0;
  for (const field of container.querySelectorAll<HTMLElement>("[data-rule-path]")) {
    for (const prefix of (field.dataset.rulePath ?? "").split(" ")) {
      if (prefix.length > matchedLength &&
          (path === prefix || path.startsWith(`${prefix}.`) || path.startsWith(`${prefix}[`))) {
        target = field;
        matchedLength = prefix.length;
      }
    }
  }
  return target;
}

export function showStudioRuleErrors(
  container: HTMLElement,
  issues: readonly RulebookValidationIssue[],
  message: (issue: RulebookValidationIssue) => string,
) {
  const targets = new Map<HTMLElement, string[]>();
  for (const issue of issues) {
    const target = studioRuleTarget(container, issue.path);
    if (!target) continue;
    const messages = targets.get(target) ?? [];
    messages.push(message(issue));
    targets.set(target, messages);
  }

  const cleanup: (() => void)[] = [];
  for (const [target, messages] of targets) {
    const control = target.matches("input, select, textarea");
    const note = document.createElement("small");
    note.id = `st-rule-error-${cleanup.length}`;
    note.className = "studio-rule-error";
    note.textContent = [...new Set(messages)].join(" ");
    const invalid = target.getAttribute("aria-invalid");
    const describedBy = target.getAttribute("aria-describedby");
    if (control) {
      // The direct description reference announces the error without adding it to the label.
      note.setAttribute("aria-hidden", "true");
      target.setAttribute("aria-invalid", "true");
      target.setAttribute("aria-describedby", [describedBy, note.id].filter(Boolean).join(" "));
      target.after(note);
    } else if (target.matches("button, p")) {
      target.after(note);
    } else if (target instanceof HTMLDetailsElement) {
      target.before(note);
    } else if (target instanceof HTMLFieldSetElement) {
      target.prepend(note);
    } else {
      (target.querySelector(".studio-compact-row-copy") ?? target).append(note);
    }
    cleanup.push(() => {
      note.remove();
      if (!control) return;
      if (invalid === null) target.removeAttribute("aria-invalid");
      else target.setAttribute("aria-invalid", invalid);
      if (describedBy === null) target.removeAttribute("aria-describedby");
      else target.setAttribute("aria-describedby", describedBy);
    });
  }
  return () => cleanup.forEach(remove => remove());
}
