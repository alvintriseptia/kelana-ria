import park from "../assets/map-tokens/park.svg";
import station from "../assets/map-tokens/station.svg";
import museum from "../assets/map-tokens/museum.svg";
import landmark from "../assets/map-tokens/landmark.svg";
import literasi from "./blok-m/literasi.webp";
import square from "./blok-m/square.webp";
import terminal from "./blok-m/terminal.webp";

export function cityToken(name: string) {
  if (/\b(taman|park|hutan|kebun)\b/i.test(name)) return "park";
  if (/\b(stasiun|halte|mrt|terminal|transit|csw)\b/i.test(name)) return "station";
  if (/\b(museum|galeri|monumen|perpustakaan)\b/i.test(name)) return "museum";
}

export function cityArt(name: string) {
  return { park, station, museum, landmark }[cityToken(name) ?? "landmark"];
}

export function cityScene(pack: string, id: string) {
  if (pack !== "official-rediscover-blok-m") return;
  switch (id) {
    case "bm-taman-literasi": return literasi;
    case "bm-blok-m-square": return square;
    case "bm-terminal-blok-m": return terminal;
  }
}
