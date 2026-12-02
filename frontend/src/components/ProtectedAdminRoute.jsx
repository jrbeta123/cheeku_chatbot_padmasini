
import { useEffect, useState } from "react";
import { Navigate, Outlet } from "react-router-dom";
import { adminRequest } from "./adminApi";

function ProtectedAdminRoute() {
    const hasToken = Boolean(sessionStorage.getItem("admin_token"));
    const [status, setStatus] = useState(
        hasToken ? "checking" : "unauthorized"
    );

    useEffect(() => {
        let active = true;

        if (!hasToken) return undefined;

        adminRequest("/me")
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
                sessionStorage.removeItem("admin_token");
                sessionStorage.removeItem("admin_profile");
                setStatus("unauthorized");
            }
        });

        return () => {
            active = false;
        };
    }, [hasToken]);

    if (status === "checking") {
        return <div>Verifying administrator access...</div>;
    }

    if (status === "unauthorized") {
        return <Navigate to="/admin/login" replace />;
    }

    return <Outlet />;
}

export default ProtectedAdminRoute;
