import { forwardRef, type ReactNode } from "react";
import "./device.css";

export type DeviceKind = "laptop" | "phone" | "tablet";

interface DeviceShellProps {
  kind: DeviceKind;
  /** Visible label under the device, e.g. "Virtual phone". */
  label?: string;
  status?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Drawn outline of a device that holds a vessel. Used on the landing stage and for virtual vessels.
 * Always label virtual devices as virtual where they stand in for real ones.
 */
export const DeviceShell = forwardRef<HTMLDivElement, DeviceShellProps>(function DeviceShell(
  { kind, label, status, children, className = "" },
  ref,
) {
  return (
    <div className={`device device--${kind} ${className}`}>
      <div className="device__body">
        <div className="device__screen" ref={ref}>
          {children}
        </div>
      </div>
      {kind === "laptop" && <div className="device__base" aria-hidden="true" />}
      {(label || status) && (
        <div className="device__label">
          {label && <span>{label}</span>}
          {status}
        </div>
      )}
    </div>
  );
});
