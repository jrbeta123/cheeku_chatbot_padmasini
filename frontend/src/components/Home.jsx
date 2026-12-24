import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import Header from "../navigation/Header";
import Footer from "../navigation/Footer";
import Chatbot from "./Chatbot";
import { useUserPermissions } from "./useUserPermissions";
import "./Home.css";

function Home() {
  const navigate = useNavigate();
  const { loading, permissions, error } = useUserPermissions();

  useEffect(() => {
    if (!localStorage.getItem("token")) navigate("/", { replace: true });
  }, [navigate]);

  return (
    <div id="home">
      <Header />

      <main id="chat">
        {loading ? <p role="status">Checking your access…</p> : error ? (
          <p role="alert">{error}</p>
        ) : permissions["chat.use"] ? (
          <Chatbot permissions={permissions} />
        ) : (
          <p className="home-access-notice" role="status" title="Your account does not have chat.use permission">
            Chat is disabled for this account. Contact an administrator if you need access.
          </p>
        )}
      </main>

      <Footer />
    </div>
  );
}

export default Home;