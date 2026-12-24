import { useEffect, useState } from "react";

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

export function useUserPermissions() {
  const [state, setState] = useState(() => (
    localStorage.getItem("token")
      ? { loading: true, permissions: {}, error: "" }
      : { loading: false, permissions: {}, error: "Sign in to view this page." }
  ));

  useEffect(() => {
    let active = true;
    const token = localStorage.getItem("token");
    if (!token) return undefined;

    fetch(`${API_BASE}/permissions`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to load account permissions");
        return data;
      })
      .then((data) => {
        if (active) setState({ loading: false, permissions: data.permissions || {}, error: "" });
      })
      .catch((error) => {
        if (active) setState({ loading: false, permissions: {}, error: error.message || "Unable to load account permissions" });
      });

    return () => {
      active = false;
    };
  }, []);

  return state;
}
