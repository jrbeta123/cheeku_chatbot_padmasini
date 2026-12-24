import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Header from "../navigation/Header";
import Footer from "../navigation/Footer";
import { useUserPermissions } from "./useUserPermissions";
import "./TeachersDirectory.css";

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

function TeachersDirectory() {
  const navigate = useNavigate();
  const { loading: checkingPermissions, permissions, error: permissionError } = useUserPermissions();
  const [teachers, setTeachers] = useState([]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!localStorage.getItem("token")) navigate("/", { replace: true });
  }, [navigate]);

  useEffect(() => {
    if (checkingPermissions || permissionError || !permissions["teachers.view"]) {
      return;
    }
    let active = true;
    fetch(`${API_BASE}/teachers`, {
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to load teachers");
        return data;
      })
      .then((data) => {
        if (active) setTeachers(data);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || "Unable to load teachers");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [checkingPermissions, permissionError, permissions]);

  useEffect(() => {
    if (!selected) return undefined;
    const previousFocus = document.activeElement;
    const dialog = document.querySelector(".teacher-profile-dialog");
    const focusable = dialog?.querySelectorAll("button, [href], [tabindex]:not([tabindex='-1'])");
    focusable?.[0]?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") setSelected(null);
      if (event.key === "Tab" && focusable?.length) {
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [selected]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return teachers;
    return teachers.filter((teacher) => [
      teacher.display_name,
      teacher.full_name,
      teacher.bio,
      ...(teacher.languages_taught || []).map((item) => item.language),
      ...(teacher.specializations || []),
    ].some((value) => value?.toLowerCase().includes(query)));
  }, [search, teachers]);

  const closeProfile = () => setSelected(null);
  const blocked = !checkingPermissions && !permissionError && !permissions["teachers.view"];

  return (
    <div className="teachers-page">
      <Header />
      <main className="teachers-main">
        <header className="teachers-heading">
          <span className="teachers-eyebrow">LEARN WITH A GUIDE</span>
          <h1>Meet our language teachers</h1>
          <p>Explore instructor profiles, languages, teaching experience, and availability.</p>
          <label className="teachers-search">
            <span className="visually-hidden">Search teachers</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by language, name, or specialty" />
          </label>
        </header>

        {checkingPermissions && <div className="teachers-grid" aria-label="Loading teachers">{[1, 2, 3].map((item) => <div className="teacher-skeleton" key={item} />)}</div>}
        {permissionError && <p className="teachers-notice" role="alert">{permissionError}</p>}
        {blocked && <p className="teachers-notice" role="status" title="Your account does not have teachers.view permission">Your account does not have access to the teacher directory.</p>}
        {error && <p className="teachers-notice" role="alert">{error}</p>}
        {loading && !checkingPermissions && !blocked && !permissionError && <div className="teachers-grid" aria-label="Loading teachers">{[1, 2, 3].map((item) => <div className="teacher-skeleton" key={item} />)}</div>}
        {!loading && !checkingPermissions && !blocked && !permissionError && !error && visible.length === 0 && (
          <p className="teachers-empty">No active teachers match your search.</p>
        )}
        {!loading && !checkingPermissions && !blocked && !permissionError && !error && visible.length > 0 && (
          <section className="teachers-grid" aria-label="Language teachers">
            {visible.map((teacher, index) => (
              <article className="teacher-card" key={teacher.id} style={{ "--teacher-order": index }}>
                <div className="teacher-card-top">
                  {teacher.avatar_url
                    ? <img src={teacher.avatar_url} alt="" loading="lazy" />
                    : <span className="teacher-avatar" aria-hidden="true">{(teacher.display_name || teacher.full_name).slice(0, 1)}</span>}
                  <div><h2>{teacher.display_name || teacher.full_name}</h2><p>{teacher.years_experience ?? 0} years teaching</p></div>
                </div>
                <div className="teacher-language-list">
                  {teacher.languages_taught?.map((item) => <span key={`${item.language}-${item.proficiency}`}>{item.language} · {item.proficiency}</span>)}
                </div>
                <p className="teacher-bio">{teacher.bio || "Language instruction tailored to your learning goals."}</p>
                <div className="teacher-card-footer">
                  <span>{teacher.specializations?.slice(0, 2).join(" · ") || "Language learning"}</span>
                  <button type="button" onClick={() => setSelected(teacher)}>View profile</button>
                </div>
              </article>
            ))}
          </section>
        )}
      </main>
      <Footer />

      {selected && (
        <div className="teacher-profile-backdrop" onMouseDown={(event) => event.target === event.currentTarget && closeProfile()}>
          <section className="teacher-profile-dialog" role="dialog" aria-modal="true" aria-labelledby="teacher-profile-title" tabIndex="-1">
            <header>
              <div>
                <span className="teachers-eyebrow">TEACHER PROFILE</span>
                <h2 id="teacher-profile-title">{selected.display_name || selected.full_name}</h2>
              </div>
              <button type="button" onClick={closeProfile} aria-label="Close teacher profile">×</button>
            </header>
            <div className="teacher-profile-body">
              {selected.avatar_url
                ? <img className="teacher-profile-photo" src={selected.avatar_url} alt="" />
                : <span className="teacher-avatar teacher-profile-avatar" aria-hidden="true">{(selected.display_name || selected.full_name).slice(0, 1)}</span>}
              <p>{selected.bio || "No biography is available."}</p>
              <h3>Languages and proficiency</h3>
              <ul>{selected.languages_taught?.map((item) => <li key={`${item.language}-${item.proficiency}`}>{item.language} — {item.proficiency}</li>)}</ul>
              <h3>Credentials</h3><p>{selected.credentials?.join(", ") || "Not listed"}</p>
              <h3>Specializations</h3><p>{selected.specializations?.join(", ") || "Not listed"}</p>
              <h3>Availability</h3><p>{selected.availability?.join(", ") || "Contact the platform for availability"} · {selected.timezone || "UTC"}</p>
              <h3>Rate</h3><p>{selected.hourly_rate == null ? "Contact for rates" : selected.hourly_rate}</p>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default TeachersDirectory;
