// Existing bookmarks follow the same path as the homepage. Only load
// the one-device engine and its bundled street data on explicit request.
if (new URLSearchParams(location.search).get("local") === "1") {
  await import("./game.js");
} else {
  location.replace("/catalog?format=claim-the-city&rush=1");
}
