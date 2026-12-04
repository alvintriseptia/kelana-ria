export function catalogUrl(origin) {
  return `${origin.replace(/\/$/, "")}/catalog`;
}

export async function openEdition(page, format, board = "compact") {
  const area = board === "jakarta-wide" ? "wide" : "compact";
  const game = format === "hide-and-seek" ? "seek" : "claim";
  const packId = `official-jakarta-${area}-${game}`;
  await page.locator(`.arena-row[data-pack-id="${packId}"]`).first().click();
  await page.getByRole("link", { name: "Detail edisi", exact: true }).click();
}
