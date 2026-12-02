
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

const API = import.meta.env.VITE_API_URL || "http://localhost:5000";

function AdminDashboard() {
    const navigate = useNavigate();

    const [admin, setAdmin] = useState("");
    const [stats, setStats] = useState({
        total_users: 0,
        active_users: 0
    });

    useEffect(() => {
        fetch(`${API}/api/admin/dashboard`, {
            credentials: "include"
        })
        .then(async (response) => {
            if (!response.ok) {
                throw new Error("Unable to load dashboard");
            }

            return response.json();
        })
        .then((data) => {
            setAdmin(data.username);
            setStats(data.statistics);
        })
        .catch(() => {
            navigate("/admin/login", { replace: true });
        });
    }, [navigate]);

    const handleLogout = async () => {
        try {
            const csrfResponse = await fetch(
                `${API}/api/admin/csrf`,
                { credentials: "include" }
            );

            const csrfData = await csrfResponse.json();

            const response = await fetch(
                `${API}/api/admin/logout`,
                {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "X-CSRF-Token": csrfData.csrf_token
                    }
                }
            );

            if (!response.ok) {
                throw new Error("Logout failed");
            }

            navigate("/admin/login", { replace: true });

        } catch (error) {
            alert(error.message);
        }
    };

    return (
        <div style={{
            minHeight: "100vh",
            background: "#f3f4f6",
            padding: "30px"
        }}>

            <header style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "35px"
            }}>
                <div>
                    <h1>Admin Dashboard</h1>
                    <p>Welcome, {admin}</p>
                </div>

                <button onClick={handleLogout}>
                    Logout
                </button>
            </header>

            <div style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: "20px"
            }}>

                <div className="admin-stat-card">
                    <h3>Total Users</h3>
                    <h1>{stats.total_users}</h1>
                </div>

                <div className="admin-stat-card">
                    <h3>Active Users</h3>
                    <h1>{stats.active_users}</h1>
                </div>

            </div>

            <section style={{
                marginTop: "35px",
                background: "white",
                padding: "25px",
                borderRadius: "12px"
            }}>
                <h2>Administration</h2>
                <p>Admin authentication is active.</p>
                <p>More management modules can be added here.</p>
            </section>

        </div>
    );
}

export default AdminDashboard;
