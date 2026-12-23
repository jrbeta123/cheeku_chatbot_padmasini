import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Chatbot from "./Chatbot";
import { adminRequest, adminRequestBlob } from "./adminApi";
import { COURSE_CATEGORIES, groupMaterialsByChapter } from "./courseManagement";
import "./AdminDashboard.css";

const SECTIONS = [
  { id: "overview", label: "Overview", icon: "▦" },
  { id: "users", label: "Users", icon: "♙" },
  { id: "materials", label: "Course Management", icon: "▧" },
  { id: "admins", label: "Administrators", icon: "♧" },
  { id: "chatbot", label: "Cheeku Chatbot", icon: "✦" },
];

const EMPTY_STATS = {
  total_users: 0,
  total_materials: 0,
  total_admins: 0,
};
const PAGE_LOADED_AT = Date.now();
const TODAY_LABEL = new Date().toLocaleDateString(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});

function getAdminName() {
  try {
    return JSON.parse(sessionStorage.getItem("admin_profile") || "{}").username || "Administrator";
  } catch {
    return "Administrator";
  }
}

function getAdminId() {
  try {
    return JSON.parse(sessionStorage.getItem("admin_profile") || "{}").id || "";
  } catch {
    return "";
  }
}

function formatDate(value) {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not available"
    : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function ManagementModal({
  entity,
  record,
  onClose,
  onSave,
  initialCategory,
  initialTopic,
  initialSubcategory,
}) {
  const [form, setForm] = useState(() => ({
    title: record?.title || "",
    type: record?.type || "video",
    chapter: record?.chapter || "",
    content: record?.content || "",
    language: record?.language || "Hindi",
    main_category: record?.main_category || initialCategory || "Grammar",
    subcategory: record?.subcategory || initialSubcategory || "Anuchhed",
    topic: record?.topic || record?.chapter || initialTopic || "",
    difficulty: record?.difficulty || "Beginner",
    display_order: record?.display_order ?? 0,
    learning_objectives: record?.learning_objectives || "",
    tags: Array.isArray(record?.tags) ? record.tags.join(", ") : (record?.tags || ""),
    reference_material: record?.reference_material || "",
    status: record?.status || "draft",
    username: record?.username || "",
    old_password: "",
    password: "",
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }));
  };
  const readOnly = entity === "user";
  const isEdit = Boolean(record);
  const isEditingSelf = entity === "admin" && isEdit && record.id === getAdminId();
  const title = {
    user: "User details",
    material: isEdit ? "Edit course material" : "Add course material",
    admin: isEdit ? "Edit administrator" : "Add administrator",
  }[entity];

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (readOnly) return;
    setSaving(true);
    setError("");
    try {
      await onSave(entity, record, form, event.currentTarget);
    } catch (saveError) {
      setError(saveError.message || "Unable to save changes");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="admin-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <header className="admin-modal-header">
          <div>
            <span className="admin-eyebrow">{isEdit ? "UPDATE RECORD" : "NEW RECORD"}</span>
            <h2 id="modal-title">{title}</h2>
          </div>
          <button type="button" className="admin-icon-button" onClick={onClose} aria-label="Close dialog">×</button>
        </header>

        <form onSubmit={handleSubmit} className="admin-form">
          {entity === "user" && (
            <div className="admin-detail-list">
              <div><span>Name</span><strong>{record?.name || "—"}</strong></div>
              <div><span>Email</span><strong>{record?.email || "—"}</strong></div>
              <div><span>Registered</span><strong>{formatDate(record?.registration_date)}</strong></div>
              <div><span>User ID</span><strong>{record?.id}</strong></div>
            </div>
          )}

          {entity === "material" && (
            <>
              <label>Title
                <input value={form.title} onChange={update("title")} maxLength={200} required />
              </label>
              <div className="admin-form-row">
                <label>Language
                  <select value={form.language} onChange={update("language")}>
                    <option value="Hindi">Hindi (हिंदी)</option>
                  </select>
                </label>
                <label>Main category
                  <select value={form.main_category} onChange={update("main_category")}>
                    <option value="Grammar">Hindi Grammar (हिंदी व्याकरण)</option>
                    <option value="Reading Comprehension">Reading Comprehension (पठन बोध)</option>
                  </select>
                </label>
              </div>
              {form.main_category === "Reading Comprehension" && (
                <label>Subcategory
                  <select value={form.subcategory} onChange={update("subcategory")}>
                    <option value="Anuchhed">Anuchhed (अनुच्छेद)</option>
                    <option value="Gadya">Gadya (गद्य)</option>
                  </select>
                </label>
              )}
              <label>Topic / chapter name
                <input value={form.topic} onChange={update("topic")} maxLength={150} required />
              </label>
              <div className="admin-form-row">
                <label>Material type
                  <select value={form.type} onChange={update("type")}>
                    <option value="rich_text">Rich text</option>
                    <option value="text">Plain text</option>
                    <option value="pdf">PDF</option>
                    <option value="image">Image</option>
                    <option value="video">Video</option>
                  </select>
                </label>
                <label>Difficulty
                  <select value={form.difficulty} onChange={update("difficulty")}>
                    <option value="Beginner">Beginner</option>
                    <option value="Intermediate">Intermediate</option>
                    <option value="Advanced">Advanced</option>
                  </select>
                </label>
              </div>
              {form.type === "text" || form.type === "rich_text" ? (
                <label>Learning content
                  <textarea value={form.content} onChange={update("content")} rows="8" required />
                </label>
              ) : (
                <label>Upload file {record?.file_name && <span className="admin-field-hint">(Current: {record.file_name})</span>}
                  <input
                    name="file"
                    type="file"
                    accept={form.type === "video" ? "video/mp4,video/webm,video/quicktime" : form.type === "pdf" ? "application/pdf" : "image/png,image/jpeg,image/gif,image/webp"}
                    required={!record || !record.file_url || record.type !== form.type}
                  />
                </label>
              )}
              <label>Description
                <textarea value={form.description} onChange={update("description")} rows="3" maxLength={2000} />
              </label>
              <label>Learning objectives
                <textarea value={form.learning_objectives} onChange={update("learning_objectives")} rows="3" maxLength={3000} />
              </label>
              <div className="admin-form-row">
                <label>Keywords / tags
                  <input value={form.tags} onChange={update("tags")} placeholder="grammar, hindi, vowels" />
                </label>
                <label>Display order
                  <input type="number" min="0" step="1" value={form.display_order} onChange={update("display_order")} />
                </label>
              </div>
              <label>Optional reference material
                <input value={form.reference_material} onChange={update("reference_material")} maxLength={2000} />
              </label>
              <label>Publication status
                <select value={form.status} onChange={update("status")}>
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                </select>
              </label>
            </>
          )}

          {entity === "admin" && (
            <>
              <label>Username
                <input value={form.username} onChange={update("username")} minLength={3} maxLength={80} autoComplete="off" required />
              </label>
              {isEditingSelf && (
                <label>Old password (required to set a new password)
                  <input
                    type="password"
                    value={form.old_password}
                    onChange={update("old_password")}
                    autoComplete="current-password"
                    placeholder="Enter your current password"
                    required={Boolean(form.password)}
                  />
                </label>
              )}
              <label>{isEdit ? "New password (leave blank to keep current)" : "Password"}
                <input
                  type="password"
                  value={form.password}
                  onChange={update("password")}
                  minLength={8}
                  autoComplete="new-password"
                  required={!isEdit}
                />
              </label>
              <p className="admin-form-note">Passwords are stored as secure hashes and are never shown in the dashboard.</p>
            </>
          )}

          {error && <div className="admin-alert admin-alert-error" role="alert">{error}</div>}
          <footer className="admin-modal-actions">
            <button type="button" className="admin-button admin-button-quiet" onClick={onClose}>Close</button>
            {!readOnly && (
              <button type="submit" className="admin-button admin-button-primary" disabled={saving}>
                {saving ? "Saving…" : isEdit ? "Save changes" : "Create"}
              </button>
            )}
          </footer>
        </form>
      </section>
    </div>
  );
}

function MaterialPreview({ preview, onClose }) {
  if (!preview) return null;
  const { item, url, loading, error } = preview;

  return (
    <div className="admin-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="admin-modal admin-preview-modal" role="dialog" aria-modal="true" aria-labelledby="preview-title">
        <header className="admin-modal-header">
          <div>
            <span className="admin-eyebrow">{item.language} · {item.main_category}{item.subcategory ? ` / ${item.subcategory}` : ""} · {item.topic || item.chapter}</span>
            <h2 id="preview-title">{item.title}</h2>
          </div>
          <button type="button" className="admin-icon-button" onClick={onClose} aria-label="Close preview">×</button>
        </header>
        <div className="admin-preview-content">
          {loading && <p className="admin-muted">Loading material…</p>}
          {error && <p className="admin-alert admin-alert-error">{error}</p>}
          {!loading && !error && item.type === "text" && <p className="admin-material-text">{item.content}</p>}
          {!loading && !error && item.type === "rich_text" && (
            <div className="admin-material-text" dangerouslySetInnerHTML={{ __html: item.content }} />
          )}
          {!loading && !error && url && item.type === "image" && <img src={url} alt={item.title} />}
          {!loading && !error && url && item.type === "video" && <video src={url} controls />}
          {!loading && !error && url && item.type === "pdf" && <iframe src={url} title={item.title} />}
        </div>
      </section>
    </div>
  );
}

function AdminDashboard() {
  const navigate = useNavigate();
  const [admin, setAdmin] = useState(getAdminName);
  const [section, setSection] = useState("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [stats, setStats] = useState(EMPTY_STATS);
  const [activity, setActivity] = useState([]);
  const [users, setUsers] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [userDateFilter, setUserDateFilter] = useState("all");
  const [selectedLanguage, setSelectedLanguage] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [selectedChapterId, setSelectedChapterId] = useState(null);
  const [difficultyFilter, setDifficultyFilter] = useState("All");
  const [modal, setModal] = useState(null);
  const [preview, setPreview] = useState(null);

  const loadDashboard = useCallback(async () => {
    const data = await adminRequest("/dashboard");
    setStats({ ...EMPTY_STATS, ...data.statistics });
    setActivity(data.recent_activity || []);
  }, []);

  const loadSection = useCallback(async (target) => {
    const path = {
      users: "/users",
      materials: "/materials",
      admins: "/admins",
    }[target];
    if (!path) return;
    if (target === "materials") {
      const data = await adminRequest(path);
      setMaterials(data);
      return;
    }
    const data = await adminRequest(path);
    if (target === "users") setUsers(data);
    if (target === "materials") setMaterials(data);
    if (target === "admins") setAdmins(data);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      await loadDashboard();
      await loadSection(section);
      setError("");
    } catch (loadError) {
      setError(loadError.message || "Unable to refresh dashboard data");
    } finally {
      setLoading(false);
    }
  }, [loadDashboard, loadSection, section]);

  useEffect(() => {
    let active = true;
    adminRequest("/dashboard")
      .then((data) => {
        if (!active) return;
        setStats({ ...EMPTY_STATS, ...data.statistics });
        setActivity(data.recent_activity || []);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || "Unable to load dashboard data");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => () => {
    if (preview?.url) URL.revokeObjectURL(preview.url);
  }, [preview?.url]);

  const visibleUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    const earliest = userDateFilter === "all" ? 0 : PAGE_LOADED_AT - Number(userDateFilter) * 86400000;
    return users.filter((user) => {
      const matchesSearch = !query || [user.name, user.email].some((value) => value?.toLowerCase().includes(query));
      const registeredAt = new Date(user.registration_date).getTime();
      return matchesSearch && (userDateFilter === "all" || (Number.isFinite(registeredAt) && registeredAt >= earliest));
    });
  }, [search, userDateFilter, users]);

  const visibleMaterials = useMemo(() => {
    const query = search.trim().toLowerCase();
    return materials.filter((material) => (
      !query || [material.title, material.language, material.main_category, material.subcategory, material.topic, material.type].some((value) => value?.toLowerCase().includes(query))
    ));
  }, [materials, search]);

  const visibleAdmins = useMemo(() => {
    const query = search.trim().toLowerCase();
    return admins.filter((item) => !query || item.username.toLowerCase().includes(query));
  }, [admins, search]);

  const courseChapters = useMemo(
    () => selectedCourse ? groupMaterialsByChapter(materials, selectedCourse) : [],
    [materials, selectedCourse],
  );
  const selectedChapter = courseChapters.find((chapter) => chapter.id === selectedChapterId);
  const matchingMaterialIds = new Set(visibleMaterials.map((item) => item.id));
  const workspaceMaterials = (selectedChapter
    ? selectedChapter.materials
    : courseChapters.flatMap((chapter) => chapter.materials)
  ).filter((item) => matchingMaterialIds.has(item.id)
    && (difficultyFilter === "All" || item.difficulty === difficultyFilter));

  const selectSection = async (nextSection) => {
    setSection(nextSection);
    setSearch("");
    setSelectedLanguage(false);
    setSelectedCourse(null);
    setSelectedChapterId(null);
    setDifficultyFilter("All");
    setMobileNavOpen(false);
    if (["users", "materials", "admins"].includes(nextSection)) {
      setLoading(true);
      setError("");
      try {
        await loadSection(nextSection);
      } catch (loadError) {
        setError(loadError.message || "Unable to load this section");
      } finally {
        setLoading(false);
      }
    }
  };

  const handleLogout = async () => {
    try {
      await adminRequest("/logout", { method: "POST" });
    } catch (logoutError) {
      setError(logoutError.message || "Unable to contact the server during logout");
    } finally {
      sessionStorage.removeItem("admin_token");
      sessionStorage.removeItem("admin_profile");
      navigate("/admin/login", { replace: true });
    }
  };

  const handleSave = async (entity, record, form, formElement) => {
    const route = {
      material: "materials",
      admin: "admins",
    }[entity];
    const path = `/${route}${record ? `/${record.id}` : ""}`;
    const method = record ? "PATCH" : "POST";
    let body;
    if (entity === "material") {
      body = new FormData();
      [
        "title", "type", "chapter", "description", "content",
        "language", "main_category", "subcategory", "topic", "difficulty",
        "display_order", "learning_objectives", "tags", "reference_material", "status",
      ].forEach((field) => {
        if (field === "chapter") {
          body.append(field, form.topic || "");
          return;
        }
        body.append(field, form[field] || "");
      });
      const file = formElement.elements.file?.files?.[0];
      if (file) body.append("file", file);
    } else {
      const isEditingSelf = Boolean(record && record.id === getAdminId());
      const payload = {
        username: form.username,
        ...(form.password ? { password: form.password } : {}),
        ...(isEditingSelf && form.password ? { old_password: form.old_password } : {}),
      };
      body = JSON.stringify(payload);
    }
    const updated = await adminRequest(path, { method, body });
    if (entity === "admin" && record && record.id === getAdminId() && updated?.username) {
      try {
        const profile = JSON.parse(sessionStorage.getItem("admin_profile") || "{}");
        sessionStorage.setItem("admin_profile", JSON.stringify({ ...profile, username: updated.username }));
        setAdmin(updated.username);
      } catch {
        // Ignore storage errors
      }
    }
    setModal(null);
    await refresh();
  };

  const handleDelete = async (entity, record) => {
    const labels = { user: "user", material: "course material", admin: "administrator" };
    if (!window.confirm(`Delete ${labels[entity]} "${record.name || record.title || record.username}"? This cannot be undone.`)) return;
    const route = { user: "users", material: "materials", admin: "admins" }[entity];
    setError("");
    try {
      await adminRequest(`/${route}/${record.id}`, { method: "DELETE" });
      await refresh();
    } catch (deleteError) {
      setError(deleteError.message || `Unable to delete ${labels[entity]}`);
    }
  };

  const handlePublishStatus = async (item) => {
    const nextStatus = item.status === "published" ? "draft" : "published";
    setError("");
    try {
      await adminRequest(`/materials/${item.id}/publish`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      await refresh();
    } catch (publishError) {
      setError(publishError.message || "Unable to change publication status");
    }
  };

  const handleViewMaterial = async (item) => {
    setPreview({ item, url: null, loading: Boolean(item.file_url), error: "" });
    if (!item.file_url) return;
    try {
      const blob = await adminRequestBlob(item.file_url.replace("/api/admin", ""));
      setPreview((current) => current?.item.id === item.id
        ? { ...current, url: URL.createObjectURL(blob), loading: false }
        : current);
    } catch (viewError) {
      setPreview((current) => current?.item.id === item.id
        ? { ...current, loading: false, error: viewError.message || "Unable to load this file" }
        : current);
    }
  };

  const openNewRecord = (entity) => setModal({
    entity,
    record: null,
    initialCategory: selectedCourse || "Grammar",
    initialTopic: selectedChapter?.title || "",
    initialSubcategory: selectedChapter?.subcategory || "Anuchhed",
  });
  const openEditRecord = (entity, record) => setModal({ entity, record });

  const sectionName = SECTIONS.find((item) => item.id === section)?.label || "Overview";
  return (
    <div className="admin-dashboard-shell">
      {mobileNavOpen && <button className="admin-nav-scrim" onClick={() => setMobileNavOpen(false)} aria-label="Close navigation" />}
      <aside className={`admin-sidebar ${mobileNavOpen ? "is-open" : ""}`}>
        <div className="admin-brand">
          <span className="admin-brand-mark">C</span>
          <span><strong>Cheeku</strong><small>ADMIN CONSOLE</small></span>
        </div>
        <div className="admin-nav-caption">WORKSPACE</div>
        <nav className="admin-nav" aria-label="Admin dashboard sections">
          {SECTIONS.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`admin-nav-item ${section === item.id ? "is-active" : ""}`}
              onClick={() => selectSection(item.id)}
            >
              <span className="admin-nav-icon" aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
              {section === item.id && <span className="admin-nav-indicator" />}
            </button>
          ))}
        </nav>
        <div className="admin-sidebar-footer">
          <div className="admin-user-avatar">{admin.slice(0, 1).toUpperCase()}</div>
          <div className="admin-user-summary"><strong>{admin}</strong><span>Administrator</span></div>
          <button type="button" className="admin-logout-icon" onClick={handleLogout} aria-label="Log out" title="Log out">↗</button>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <button type="button" className="admin-menu-toggle" onClick={() => setMobileNavOpen(true)} aria-label="Open navigation">☰</button>
          <div className="admin-breadcrumb">Workspace <span>/</span> <strong>{sectionName}</strong></div>
          <div className="admin-topbar-actions">
            <span className="admin-today">{TODAY_LABEL}</span>
            <button type="button" className="admin-button admin-button-quiet admin-refresh" onClick={refresh} disabled={loading}>
              <span aria-hidden="true">↻</span> Refresh
            </button>
            <button type="button" className="admin-button admin-button-quiet admin-mobile-logout" onClick={handleLogout}>Log out</button>
          </div>
        </header>

        <div className="admin-content">
          {error && (
            <div className="admin-alert admin-alert-error" role="alert">
              {error}
              <button type="button" onClick={() => setError("")} aria-label="Dismiss error">×</button>
            </div>
          )}

          {section === "overview" && (
            <>
              <div className="admin-page-heading">
                <div><span className="admin-eyebrow">OVERVIEW</span><h1>Good to see you, {admin}</h1><p>Here’s what’s happening across your learning platform.</p></div>
              </div>
              <section className="admin-stat-grid" aria-label="Dashboard statistics">
                {[
                  { label: "Registered users", value: stats.total_users, icon: "♙", tone: "mint" },
                  { label: "Course materials", value: stats.total_materials, icon: "▧", tone: "blue" },
                  { label: "Administrators", value: stats.total_admins, icon: "♧", tone: "purple" },
                ].map((stat) => (
                  <article className="admin-stat-card" key={stat.label}>
                    <div className={`admin-stat-icon ${stat.tone}`}>{stat.icon}</div>
                    <span>{stat.label}</span>
                    <strong>{stat.value.toLocaleString()}</strong>
                    <small>Across the platform</small>
                  </article>
                ))}
              </section>
              <section className="admin-panel admin-activity-panel">
                <div className="admin-panel-heading">
                  <div><span className="admin-eyebrow">LATEST UPDATES</span><h2>Recent activity</h2></div>
                  <button type="button" className="admin-text-button" onClick={refresh}>Refresh activity <span aria-hidden="true">→</span></button>
                </div>
                {loading ? <p className="admin-empty">Loading activity…</p> : activity.length === 0 ? (
                  <p className="admin-empty">Activity will appear here as users and learning content are added.</p>
                ) : (
                  <ul className="admin-activity-list">
                    {activity.map((item, index) => (
                      <li key={`${item.type}-${item.created_at}-${index}`}>
                        <span className={`admin-activity-dot ${item.type || "user"}`} />
                        <span className="admin-activity-description">{item.description}</span>
                        <time>{formatDate(item.created_at)}</time>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}

          {section === "chatbot" && (
            <div className="admin-chatbot-page">
              <div className="admin-page-heading"><div><span className="admin-eyebrow">CHEEKU ASSISTANT</span><h1>Chatbot</h1><p>Open Cheeku to try the existing assistant experience.</p></div></div>
              <div className="admin-chatbot-card"><span className="admin-chatbot-mark">✦</span><h2>Meet Cheeku</h2><p>Your Padmasini learning assistant is ready.</p><Chatbot /></div>
            </div>
          )}

          {section === "users" && (
            <section className="admin-management">
              <div className="admin-page-heading"><div><span className="admin-eyebrow">ACCOUNTS</span><h1>User management</h1><p>Review and manage registered learner accounts.</p></div></div>
              <div className="admin-panel">
                <div className="admin-table-toolbar">
                  <div><h2>All users <span className="admin-count">{visibleUsers.length}</span></h2><p>Names and registration details from MongoDB.</p></div>
                  <div className="admin-table-filters">
                    <input className="admin-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or email" aria-label="Search users" />
                    <select value={userDateFilter} onChange={(event) => setUserDateFilter(event.target.value)} aria-label="Filter users by registration date">
                      <option value="all">Any date</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="365">Last year</option>
                    </select>
                  </div>
                </div>
                <div className="admin-table-wrap">
                  <table className="admin-table"><thead><tr><th>Name</th><th>Email</th><th>Registered</th><th>Actions</th></tr></thead>
                    <tbody>{visibleUsers.map((user) => (
                      <tr key={user.id}><td><strong className="admin-table-primary">{user.name || "—"}</strong></td><td>{user.email || "—"}</td><td>{formatDate(user.registration_date)}</td>
                        <td><div className="admin-row-actions"><button type="button" className="admin-action-button" onClick={() => setModal({ entity: "user", record: user })}>View</button><button type="button" className="admin-action-button is-danger" onClick={() => handleDelete("user", user)}>Delete</button></div></td>
                      </tr>
                    ))}</tbody>
                  </table>
                  {!loading && visibleUsers.length === 0 && <p className="admin-empty">No users match your search.</p>}
                  {loading && <p className="admin-empty">Loading users…</p>}
                </div>
              </div>
            </section>
          )}

          {section === "materials" && (
            <section className={`admin-management ${selectedCourse ? "is-course-workspace" : ""}`}>
              {selectedCourse ? (
                <div className="admin-subject-workspace">
                  <aside className="admin-subject-sidebar">
                    <button
                      type="button"
                      className="admin-subject-back"
                      onClick={() => { setSelectedCourse(null); setSelectedChapterId(null); setDifficultyFilter("All"); setSearch(""); }}
                    >
                      ← Hindi courses
                    </button>
                    <h2>Topics</h2>
                    <nav aria-label={`${COURSE_CATEGORIES.find((course) => course.id === selectedCourse)?.label} topics`}>
                      <button
                        type="button"
                        className={`admin-subject-nav-item ${selectedChapterId === null ? "is-active" : ""}`}
                        onClick={() => setSelectedChapterId(null)}
                      >
                        <span className="admin-subject-nav-icon" aria-hidden="true">▤</span>
                        <span>All topics</span>
                      </button>
                      {courseChapters.map((chapter) => (
                        <button
                          type="button"
                          className={`admin-subject-nav-item ${selectedChapterId === chapter.id ? "is-active" : ""}`}
                          key={chapter.id}
                          onClick={() => setSelectedChapterId(chapter.id)}
                        >
                          <span className="admin-subject-nav-icon" aria-hidden="true">▤</span>
                          <span>{chapter.title}</span>
                        </button>
                      ))}
                      {!loading && courseChapters.length === 0 && <p className="admin-subject-empty">No topics available.</p>}
                    </nav>
                  </aside>

                  <div className="admin-subject-content">
                    <div className="admin-subject-heading">
                      <div>
                        <p>Selected: <strong>{COURSE_CATEGORIES.find((course) => course.id === selectedCourse)?.label}</strong></p>
                        <h1>{selectedChapter?.title || "All topics"}</h1>
                        {selectedChapter?.subcategory && <span>{selectedChapter.subcategory}</span>}
                      </div>
                      <button type="button" className="admin-button admin-button-primary" onClick={() => openNewRecord("material")}>＋ Add course material</button>
                    </div>

                    <div className="admin-subject-controls">
                      <label>
                        Difficulty
                        <select value={difficultyFilter} onChange={(event) => setDifficultyFilter(event.target.value)}>
                          <option value="All">All levels</option>
                          <option value="Beginner">Beginner</option>
                          <option value="Intermediate">Intermediate</option>
                          <option value="Advanced">Advanced</option>
                        </select>
                      </label>
                      <input className="admin-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search course materials" aria-label="Search course materials" />
                    </div>

                    {loading ? <p className="admin-empty">Loading learning materials…</p> : workspaceMaterials.length === 0 ? (
                      <p className="admin-empty">{selectedChapter ? "No materials match this selection." : "No learning materials are available in this course."}</p>
                    ) : (
                      <div className="admin-subject-material-list">
                        {workspaceMaterials.map((item) => (
                          <article className="admin-subject-material" key={item.id}>
                            <div className="admin-subject-material-heading">
                              <div>
                                {!selectedChapter && <span className="admin-subject-material-topic">{item.topic || item.chapter || "Untitled topic"}</span>}
                                <h2>{item.title}</h2>
                              </div>
                              <div className="admin-course-section-meta">
                                <span className={`admin-type-badge ${item.type}`}>{item.type}</span>
                                <span className={`admin-status-badge ${item.status === "published" ? "is-published" : ""}`}>{item.status || "draft"}</span>
                              </div>
                            </div>
                            <p>{item.description || item.learning_objectives || "Learning section"}</p>
                            <div className="admin-subject-material-footer">
                              <span>{item.difficulty || "Unspecified difficulty"} · Section order: {item.display_order ?? 0}</span>
                              <div className="admin-course-section-actions">
                                <button type="button" className="admin-action-button" onClick={() => handleViewMaterial(item)}>View</button>
                                <button type="button" className="admin-action-button" onClick={() => openEditRecord("material", item)}>Edit</button>
                                <button type="button" className="admin-action-button" onClick={() => handlePublishStatus(item)}>{item.status === "published" ? "Unpublish" : "Publish"}</button>
                                <button type="button" className="admin-action-button is-danger" onClick={() => handleDelete("material", item)}>Delete</button>
                              </div>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="admin-page-heading">
                    <div>
                      <span className="admin-eyebrow">COURSE MANAGEMENT</span>
                      <h1>{selectedLanguage ? "Hindi courses" : "Course Management"}</h1>
                      <p>{selectedLanguage ? "Choose Hindi Grammar or Literature to browse its topics." : "Choose a language to manage its courses."}</p>
                    </div>
                  </div>
                  <div className="admin-course-toolbar">
                    <h2>{selectedLanguage ? "Hindi courses" : "Languages"} <span className="admin-count">{selectedLanguage ? COURSE_CATEGORIES.length : 1}</span></h2>
                    <input className="admin-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search course materials" aria-label="Search course materials" />
                  </div>

                  {loading ? <p className="admin-empty">Loading learning materials…</p> : (
                    <>
                      {!selectedLanguage && (
                        <div className="admin-language-grid">
                          <button
                            type="button"
                            className="admin-language-card"
                            onClick={() => setSelectedLanguage(true)}
                          >
                            <span className="admin-language-card-eyebrow">AVAILABLE LANGUAGE</span>
                            <strong>Hindi</strong>
                            <span className="admin-language-card-native" lang="hi">हिंदी</span>
                            <span className="admin-language-card-footer">Open Hindi courses <span aria-hidden="true">→</span></span>
                          </button>
                        </div>
                      )}

                      {selectedLanguage && (
                        <div className="admin-course-grid">
                          {COURSE_CATEGORIES.map((course) => {
                            const courseMaterials = visibleMaterials.filter((item) => item.main_category === course.id);
                            const chapterCount = groupMaterialsByChapter(courseMaterials, course.id).length;
                            return (
                              <button
                                type="button"
                                className="admin-course-card"
                                key={course.id}
                                onClick={() => { setSelectedCourse(course.id); setSelectedChapterId(null); setDifficultyFilter("All"); setSearch(""); }}
                              >
                                <span className="admin-course-card-icon" aria-hidden="true">{course.id === "Grammar" ? "Aa" : "文"}</span>
                                <span className="admin-eyebrow">HINDI COURSE</span>
                                <strong>{course.label}</strong>
                                <span className="admin-course-card-description">{course.description}</span>
                                <span className="admin-course-card-footer">{chapterCount} topics <span aria-hidden="true">→</span></span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </section>
          )}

          {section === "admins" && (
            <section className="admin-management">
              <div className="admin-page-heading admin-heading-with-action"><div><span className="admin-eyebrow">ACCESS CONTROL</span><h1>Administrators</h1><p>Only authenticated administrators can manage these accounts.</p></div><button type="button" className="admin-button admin-button-primary" onClick={() => openNewRecord("admin")}>＋ Add administrator</button></div>
              <div className="admin-panel">
                <div className="admin-table-toolbar"><div><h2>Active administrators <span className="admin-count">{visibleAdmins.length}</span></h2></div><input className="admin-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search administrators" aria-label="Search administrators" /></div>
                <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Administrator</th><th>Role</th><th>Added</th><th>Actions</th></tr></thead>
                  <tbody>{visibleAdmins.map((item) => <tr key={item.id}><td><strong className="admin-table-primary">{item.username}</strong>{item.id === getAdminId() && <span className="admin-you-label">You</span>}</td><td><span className="admin-type-badge admin-role-badge">{item.role}</span></td><td>{formatDate(item.created_at)}</td><td><div className="admin-row-actions"><button type="button" className="admin-action-button" onClick={() => openEditRecord("admin", item)}>Edit</button><button type="button" className="admin-action-button is-danger" onClick={() => handleDelete("admin", item)}>Delete</button></div></td></tr>)}</tbody>
                </table>{!loading && visibleAdmins.length === 0 && <p className="admin-empty">No administrators found.</p>}{loading && <p className="admin-empty">Loading administrators…</p>}</div>
              </div>
            </section>
          )}
        </div>
      </main>

      {modal && <ManagementModal
        key={`${modal.entity}-${modal.record?.id || "new"}`}
        entity={modal.entity}
        record={modal.record}
        initialCategory={modal.initialCategory}
        initialTopic={modal.initialTopic}
        initialSubcategory={modal.initialSubcategory}
        onClose={() => setModal(null)}
        onSave={handleSave}
      />}
      <MaterialPreview preview={preview} onClose={() => setPreview(null)} />
    </div>
  );
}

export default AdminDashboard;