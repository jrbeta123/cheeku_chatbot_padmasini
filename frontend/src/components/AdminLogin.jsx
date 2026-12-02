
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import "./AdminLogin.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:5000";

function AdminLogin() {
    const navigate = useNavigate();

    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    const handleLogin = async (e) => {
        e.preventDefault();

        setError("");
        setLoading(true);

        try {
            // Obtain CSRF token first
            const csrfResponse = await fetch(
                `${API}/api/admin/csrf`,
                { credentials: "include" }
            );

            if (!csrfResponse.ok) {
                throw new Error("Unable to initialize secure login");
            }

            const csrfData = await csrfResponse.json();

            // Authenticate admin
            const response = await fetch(
                `${API}/api/admin/login`,
                {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                        "X-CSRF-Token": csrfData.csrf_token
                    },
                    body: JSON.stringify({
                        username,
                        password
                    })
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message || "Invalid admin credentials"
                );
            }

            navigate("/admin/dashboard", {
                replace: true
            });

        } catch (err) {
            setError(err.message || "Login failed");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="admin-login-page">
            <div className="admin-login-card">

                <div className="admin-icon">🛡️</div>

                <h2>Administrator Login</h2>

                <p className="admin-subtitle">
                    Secure administration portal
                </p>

                <form onSubmit={handleLogin}>

                    <label>Username</label>

                    <input
                        type="text"
                        value={username}
                        onChange={(e) =>
                            setUsername(e.target.value)
                        }
                        placeholder="Enter admin username"
                        autoComplete="username"
                        required
                    />

                    <label>Password</label>

                    <input
                        type="password"
                        value={password}
                        onChange={(e) =>
                            setPassword(e.target.value)
                        }
                        placeholder="Enter password"
                        autoComplete="current-password"
                        required
                    />

                    {error && (
                        <div className="admin-error">
                            {error}
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={loading}
                    >
                        {loading ? "Authenticating..." : "Login"}
                    </button>

                </form>

                <p className="admin-security">
                    Authorized administrators only
                </p>

            </div>
        </div>
    );
}

export default AdminLogin;
