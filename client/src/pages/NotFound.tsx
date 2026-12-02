import { StateScreen } from "../design/StateScreen.tsx";

export function NotFound() {
  return <StateScreen kind="lost" title="Nothing haunts this room" text="The page you were looking for has passed on." />;
}
