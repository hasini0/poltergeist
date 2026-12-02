import { useState } from "react";
import { Link } from "react-router-dom";
import { PrefsControls } from "../design/SiteHeader.tsx";
import { Ghost } from "../spirit/Ghost.tsx";
import "./join.css";

/**
 * Where a scanned QR code lands. Visual only for now: pairing with a session is added when the
 * Soul Engine's join contract exists.
 */
export function Join() {
  const [name, setName] = useState("");
  return (
    <div className="join container">
      <div className="join__ghost">
        <Ghost presence="present" mood="curious" followPointer />
      </div>
      <p className="eyebrow">You are about to become a vessel</p>
      <h1 className="display join__title">Offer this device</h1>
      <p className="muted join__text">
        This page becomes part of a Halloween game running on other screens nearby. It only works inside this browser tab: no camera, microphone or personal data.
        Close the tab at any time to leave.
      </p>
      <label className="field join__field">
        <span className="field__label">What should the spirit call you?</span>
        <input className="input" value={name} maxLength={24} placeholder="A nickname" onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="join__prefs">
        <span className="field__label">How scary for you?</span>
        <PrefsControls />
      </div>
      <button type="button" className="btn btn--primary join__go" disabled>
        Enter the haunting
      </button>
      <p className="join__note">
        <span className="pill pill--preview">Preview</span> Live joining switches on when the Soul Engine is connected. Meanwhile, try the <Link to="/lab">vessel lab</Link>.
      </p>
    </div>
  );
}
