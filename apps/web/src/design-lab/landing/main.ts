import { mountLandingPage } from "../../landing-page";
import "../../style.css";

const unmount = mountLandingPage(document.getElementById("journey-lab")!, {
  openAbout: () => document.querySelector<HTMLDialogElement>("#lab-about")?.showModal(),
});

window.addEventListener("pagehide", event => {
  if (!event.persisted) unmount();
});
if (import.meta.hot) import.meta.hot.dispose(unmount);
