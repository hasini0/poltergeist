import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Laptop, Link2, MonitorSmartphone } from "lucide-react";

/**
 * What "Possess my phone" does ON a phone: never "scan this screen".
 * Either open an invitation (link or pasted URL) or go host from a bigger screen.
 */
export function PhoneJoinPanel({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  const open = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const url = new URL(value.trim(), window.location.origin);
      if (url.origin !== window.location.origin || !url.pathname.startsWith("/join/")) throw new Error("not an invite");
      navigate(`${url.pathname}${url.search}`);
    } catch {
      setError("That doesn't look like a POLTERGEIST invitation link.");
    }
  };

  return (
    <div className="phone-join panel" role="dialog" aria-labelledby="phone-join-title">
      <h2 id="phone-join-title" className="panel__title">
        Make this phone a vessel
      </h2>
      <ol className="phone-join__steps">
        <li>
          <Laptop size={20} aria-hidden="true" />
          <span>
            Open this site on a laptop or TV and press <strong>Possess my phone</strong> there.
          </span>
        </li>
        <li>
          <MonitorSmartphone size={20} aria-hidden="true" />
          <span>Scan the code it shows with this phone's camera. You'll join that haunting directly.</span>
        </li>
      </ol>
      <form className="phone-join__form" onSubmit={open}>
        <label className="field">
          <span className="field__label">
            <Link2 size={13} aria-hidden="true" /> Got an invitation link?
          </span>
          <input className="input" inputMode="url" placeholder="Paste it here" value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
        <button type="submit" className="btn" disabled={!value.trim()}>
          Join
        </button>
        <p className="phone-join__error" aria-live="polite">
          {error}
        </p>
      </form>
      <div className="phone-join__alt">
        <Link to="/lab" className="btn btn--quiet">
          Try all vessels on this phone
        </Link>
        <button type="button" className="btn btn--quiet" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
