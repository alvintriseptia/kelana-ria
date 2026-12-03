import { createContext } from "preact";
import { teamName } from "./tabletop-api";

export const ClaimTeamNames = createContext<(id: string) => string>(teamName);
