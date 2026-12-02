
import { useEffect, useState } from "react";
import { Navigate, Outlet } from "react-router-dom";

const API = import.meta.env.VITE_API_URL || "http://localhost:5000";

function ProtectedAdminRoute() {
    const [status, setStatus] = useState("checking");

    useEffect(() => {
        let active = true;

        fetch(`${API}/api/admin/me`, {
            credentials: "include"
        })
        .then(async (response) => {
            if (!response.ok) {
                throw new Error("Unauthorized");
            }

            return response.json();
        })
        .then((data) => {
            if (active) {
                setStatus(
                    data.authenticated &&
                    data.admin?.role === "ADMIN"
                        ? "authorized"
                        : "unauthorized"
                );
            }
        })
        .catch(() => {
            if (active) {
                setStatus("unauthorized");
            }
        });

        return () => {
            active = false;
        };
    }, []);

    if (status === "checking") {
        return <div>Verifying administrator access...</div>;
    }

    if (status === "unauthorized") {
        return <Navigate to="/admin/login" replace />;
    }

    return <Outlet />;
}

export default ProtectedAdminRoute;
