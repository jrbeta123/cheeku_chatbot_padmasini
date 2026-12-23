
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { adminRequest } from "./adminApi";
import "./AdminLogin.css";

function AdminLogin() {
    const navigate = useNavigate();
  // Default admin credentials
    const [username, setUsername] = useState("admin");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);

    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    const handleLogin = async (e) => {
        e.preventDefault();

        setError("");
        setLoading(true);

        try {
            const data = await adminRequest("/login", {
                method: "POST",
                body: JSON.stringify({ username, password }),
            });
            if (!data.token) {
                throw new Error("Admin login did not return an access token");
            }

            sessionStorage.setItem("admin_token", data.token);
            sessionStorage.setItem("admin_profile", JSON.stringify(data.admin));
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

                    <div className="admin-password-field">
                        <input
                            type={showPassword ? "text" : "password"}
                            value={password}
                            onChange={(e) =>
                                setPassword(e.target.value)
                            }
                            placeholder="Enter password"
                            autoComplete="current-password"
                            required
                        />
                        <button
                            type="button"
                            className="admin-password-toggle"
                            onClick={() => setShowPassword(!showPassword)}
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            aria-pressed={showPassword}
                        >
                            {showPassword ? "Hide" : "Show"}
                        </button>
                    </div>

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
