import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Header from "../navigation/Header";
import Footer from "../navigation/Footer";
import { useUserPermissions } from "./useUserPermissions";
import "./CourseLibrary.css";

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

function CourseLibrary() {
  const navigate = useNavigate();
  const {
    loading: permissionLoading,
    permissions,
    error: permissionError,
  } = useUserPermissions();
  const [materials, setMaterials] = useState([]);
  const [category, setCategory] = useState("Grammar");
  const [subcategory, setSubcategory] = useState("All");
  const [selected, setSelected] = useState(null);
  const [fileUrl, setFileUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      navigate("/", { replace: true });
      return;
    }
    if (permissionLoading) return;
    if (permissionError || !permissions["materials.view"]) return;

    const load = async () => {
      try {
        const response = await fetch(`${API_BASE}/materials?language=Hindi`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to load courses");
        setMaterials(data);
      } catch (loadError) {
        setError(loadError.message || "Unable to load courses");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [navigate, permissionLoading, permissionError, permissions]);

  useEffect(() => () => {
    if (fileUrl) URL.revokeObjectURL(fileUrl);
  }, [fileUrl]);

  const visible = useMemo(() => materials.filter((item) => (
    item.main_category === category
    && (category !== "Reading Comprehension" || subcategory === "All" || item.subcategory === subcategory)
  )), [category, subcategory, materials]);
  const accessError = permissionError || (
    !permissionLoading && !permissions["materials.view"]
      ? "Your account does not have access to learning materials."
      : ""
  );
  const pageError = accessError || error;
  const pageLoading = loading && !accessError;

  const openMaterial = async (item) => {
    setSelected(item);
    setFileUrl("");
    if (!item.file_url) return;
    try {
      const filePath = item.file_url.replace(/^\/api/, "");
      const response = await fetch(`${API_BASE}${filePath}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      });
      if (!response.ok) throw new Error("Unable to open this learning resource");
      const blob = await response.blob();
      setFileUrl(URL.createObjectURL(blob));
    } catch (openError) {
      setError(openError.message || "Unable to open this learning resource");
    }
  };

  return (
    <div className="course-library-page">
      <Header />
      <main className="course-library-main">
        <aside className="course-sidebar">
          <span className="course-eyebrow">COURSE MANAGEMENT</span>
          <h1>Hindi <small>हिंदी</small></h1>
          <nav aria-label="Hindi course navigation">
            <button type="button" className={category === "Grammar" ? "active" : ""} onClick={() => setCategory("Grammar")}>
              Grammar <small>व्याकरण</small>
            </button>
            <button type="button" className={category === "Reading Comprehension" ? "active" : ""} onClick={() => setCategory("Reading Comprehension")}>
              Reading Comprehension <small>पठन बोध</small>
            </button>
            {category === "Reading Comprehension" && (
              <div className="course-subnav">
                {["All", "Anuchhed", "Gadya"].map((item) => (
                  <button type="button" key={item} className={subcategory === item ? "active" : ""} onClick={() => setSubcategory(item)}>
                    {item === "All" ? "All content" : `${item === "Anuchhed" ? "Anuchhed (अनुच्छेद)" : "Gadya (गद्य)"}`}
                  </button>
                ))}
              </div>
            )}
          </nav>
        </aside>

        <section className="course-content">
          <div className="course-heading">
            <span className="course-eyebrow">{category === "Grammar" ? "HINDI GRAMMAR" : "READING COMPREHENSION"}</span>
            <h2>{category === "Grammar" ? "हिंदी व्याकरण" : subcategory === "All" ? "पठन बोध" : subcategory === "Anuchhed" ? "अनुच्छेद" : "गद्य"}</h2>
          </div>
          {pageError && <div className="course-alert" role="alert">{pageError}</div>}
          {pageLoading && <p className="course-empty">Loading learning materials…</p>}
          {!pageLoading && !pageError && visible.length === 0 && <div className="course-empty">No published materials are available in this section.</div>}
          <div className="course-card-grid">
            {visible.map((item) => (
              <article className="course-card" key={item.id}>
                <div className="course-card-meta">
                  <span>{item.difficulty}</span>
                  <span>{item.topic || item.chapter}</span>
                </div>
                <h3>{item.title}</h3>
                <p>{item.description || "Hindi learning material"}</p>
                <button type="button" onClick={() => openMaterial(item)}>Open lesson</button>
              </article>
            ))}
          </div>
        </section>
      </main>

      {selected && (
        <div className="course-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setSelected(null)}>
          <article className="course-modal" role="dialog" aria-modal="true" aria-labelledby="course-modal-title">
            <header>
              <div>
                <span className="course-eyebrow">{selected.topic || selected.chapter} · {selected.difficulty}</span>
                <h2 id="course-modal-title">{selected.title}</h2>
              </div>
              <button type="button" aria-label="Close" onClick={() => setSelected(null)}>×</button>
            </header>
            <div className="course-modal-body">
              {selected.learning_objectives && <><h3>Learning objectives</h3><p>{selected.learning_objectives}</p></>}
              {selected.type === "text" && <p className="course-text">{selected.content}</p>}
              {selected.type === "rich_text" && <div className="course-rich-text" dangerouslySetInnerHTML={{ __html: selected.content }} />}
              {selected.type === "pdf" && fileUrl && <iframe src={fileUrl} title={selected.title} />}
              {selected.type === "image" && fileUrl && <img src={fileUrl} alt={selected.title} />}
              {selected.type === "video" && fileUrl && <video src={fileUrl} controls />}
              {selected.tags?.length > 0 && <p className="course-tags"><strong>Keywords:</strong> {selected.tags.join(", ")}</p>}
              {selected.reference_material && <p><strong>Reference:</strong> {selected.reference_material}</p>}
            </div>
          </article>
        </div>
      )}
      <Footer />
    </div>
  );
}

export default CourseLibrary;
