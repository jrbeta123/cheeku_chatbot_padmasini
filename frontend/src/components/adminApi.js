const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const ADMIN_API = `${API_BASE}/api/admin`;

async function request(path, options = {}, responseType = "json") {
  const headers = new Headers(options.headers || {});
  const token = sessionStorage.getItem("admin_token");

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${ADMIN_API}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let message = "The admin request failed";
    try {
      const error = await response.json();
      message = error.message || message;
    } catch {
      // Keep the generic message when the server does not return JSON.
    }
    throw new Error(message);
  }

  if (responseType === "blob") {
    return response.blob();
  }
  if (response.status === 204) {
    return null;
  }
  return response.json();
}

export function adminRequest(path, options = {}) {
  return request(path, options);
}

export function adminRequestBlob(path, options = {}) {
  return request(path, options, "blob");
}
