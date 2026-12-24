
import {
    Routes,
    Route,
    Navigate
} from "react-router-dom";

import Login from "./components/Login";
import Home from "./components/Home";

import AdminLogin from "./components/AdminLogin";
import AdminDashboard from "./components/AdminDashboard";
import ProtectedAdminRoute from "./components/ProtectedAdminRoute";
import CourseLibrary from "./components/CourseLibrary";
import TeachersDirectory from "./components/TeachersDirectory";

import "./App.css";

function App() {

    return (
        <Routes>

            {/* --------------------------------
                NORMAL USER ROUTES
            -------------------------------- */}

            <Route
                path="/"
                element={<Login />}
            />

            <Route
                path="/home"
                element={<Home />}
            />

            <Route
                path="/courses"
                element={<CourseLibrary />}
            />

            <Route
                path="/teachers"
                element={<TeachersDirectory />}
            />


            {/* --------------------------------
                ADMIN LOGIN
            -------------------------------- */}

            <Route
                path="/admin/login"
                element={<AdminLogin />}
            />


            {/* --------------------------------
                PROTECTED ADMIN ROUTES
            -------------------------------- */}

            <Route element={<ProtectedAdminRoute />}>

                <Route
                    path="/admin/dashboard"
                    element={<AdminDashboard />}
                />

            </Route>


            {/* --------------------------------
                FALLBACK ROUTE
            -------------------------------- */}

            <Route
                path="*"
                element={<Navigate to="/" replace />}
            />

        </Routes>
    );
}

export default App;
