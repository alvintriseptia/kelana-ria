import type { Artwork } from "../../urban-journey/shared";
import opening from "./art/opening-jakarta.webp";
import openingMobile from "./art/opening-jakarta-mobile.webp";
import diorama from "./art/jakarta-diorama.webp";
import dioramaMobile from "./art/jakarta-diorama-mobile.webp";
import monument from "./art/monas-detail.webp";
import train from "./art/transit-miniature.webp";
import landmarkModel from "./art/landmark-miniature.webp";
import terminal from "./art/memory-terminal.webp";
import lane from "./art/memory-lane.webp";
import cyclists from "./art/memory-cyclists.webp";
import workshop from "./art/workshop-book.webp";
import closing from "./art/closing-merdeka.webp";

export const reviewArt: Artwork = {
  opening,
  openingMobile,
  diorama,
  dioramaMobile,
  monument,
  train,
  landmarkModel,
  memories: [terminal, lane, cyclists],
  workshop,
  closing,
};
