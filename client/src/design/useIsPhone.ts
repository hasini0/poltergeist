import { useEffect, useState } from "react";

const QUERY = "(pointer: coarse) and (max-width: 820px)";

/** True on touch phones (and small touch tablets in portrait). Used to avoid asking a phone to scan itself. */
export function useIsPhone(): boolean {
  const [phone, setPhone] = useState(() => typeof matchMedia !== "undefined" && matchMedia(QUERY).matches);
  useEffect(() => {
    const mq = matchMedia(QUERY);
    const on = () => setPhone(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return phone;
}
