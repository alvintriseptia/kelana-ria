export function plainFieldNote(note: string, maximum = 500): string {
  const text = note.replace(/[\p{Cc}\p{Bidi_Control}]/gu, "")
    .replace(/<!--[\s\S]*?-->|<\/?[A-Za-z][^<>]*>/g, "")
    .replace(/[<>]/g, "").trim();
  return Array.from(text).slice(0, maximum).join("").trimEnd();
}
