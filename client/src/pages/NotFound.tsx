import { Link } from "react-router-dom";
import { Ghost } from "../spirit/Ghost.tsx";

export function NotFound() {
  return (
    <div className="container" style={{ display: "grid", justifyItems: "center", textAlign: "center", gap: "1rem", paddingBlock: "4rem" }}>
      <div style={{ width: 140 }}>
        <Ghost presence="present" mood="frightened" />
      </div>
      <h1 className="display" style={{ fontSize: "2rem" }}>
        Nothing haunts this room
      </h1>
      <p className="muted">The page you were looking for has passed on.</p>
      <Link to="/" className="btn">
        Return to the entrance
      </Link>
    </div>
  );
}
