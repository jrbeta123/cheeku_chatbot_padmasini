import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Chatbot from "./Chatbot";
import { adminRequest, adminRequestBlob } from "./adminApi";
import { COURSE_CATEGORIES, groupMaterialsByChapter } from "./courseManagement";
import "./AdminDashboard.css";

const SECTIONS = [
  { id: "overview", label: "Overview", icon: "▦" },
  { id: "users", label: "Users", icon: "♙" },
  { id: "materials", label: "Course Management", icon: "▧" },
  { id: "teachers", label: "Teachers", icon: "♧" },
  { id: "access", label: "Access Control", icon: "⌘" },
  { id: "admins", label: "Administrators", icon: "♧" },
  { id: "chatbot", label: "Cheeku Chatbot", icon: "✦" },
];

const PERMISSIONS = [
  { id: "chat.use", label: "Use Cheeku chat", description: "Send messages to the chatbot." },
  { id: "chat.history", label: "View chat history", description: "Read saved conversations." },
  { id: "materials.view", label: "View learning materials", description: "Browse published lessons." },
  { id: "materials.upload", label: "Upload materials", description: "Add or update course resources." },
  { id: "subjects.manage", label: "Manage subjects", description: "Create and organize subjects." },
  { id: "teachers.view", label: "View teacher directory", description: "Browse active teacher profiles." },
  { id: "teachers.edit", label: "Edit teacher profiles", description: "Update language-teacher profiles." },
  { id: "users.view", label: "View users", description: "Access learner account details." },
  { id: "reports.export", label: "Export reports", description: "Download platform reports." },
];

const ACCESS_PRESETS = {
  "Read-Only Learner": {
    "chat.use": false, "chat.history": true, "materials.view": true, "materials.upload": false,
    "subjects.manage": false, "teachers.view": true, "teachers.edit": false, "users.view": false,
    "reports.export": false,
  },
  "Standard User": {
    "chat.use": true, "chat.history": true, "materials.view": true, "materials.upload": false,
    "subjects.manage": false, "teachers.view": true, "teachers.edit": false, "users.view": false,
    "reports.export": false,
  },
  "Language Instructor": {
    "chat.use": true, "chat.history": true, "materials.view": true, "materials.upload": true,
    "subjects.manage": false, "teachers.view": true, "teachers.edit": false, "users.view": false,
    "reports.export": false,
  },
  "Content Moderator": {
    "chat.use": true, "chat.history": true, "materials.view": true, "materials.upload": true,
    "subjects.manage": true, "teachers.view": true, "teachers.edit": true, "users.view": true,
    "reports.export": true,
  },
};
const TEACHING_LANGUAGES = [
  "Arabic", "Bengali", "Chinese", "English", "French", "German", "Hindi",
  "Italian", "Japanese", "Korean", "Marathi", "Portuguese", "Russian",
  "Spanish", "Tamil", "Telugu", "Urdu", "Other",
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

function useDialogAccessibility(onClose, enabled = true) {
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    if (!enabled) return undefined;
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const focusable = () => dialog?.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    ) || [];
    focusable()[0]?.focus();
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [enabled]);
  return dialogRef;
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
    email: record?.email || "",
    phone_number: record?.phone_number || "",
    old_password: "",
    password: "",
    full_name: record?.full_name || "",
    display_name: record?.display_name || "",
    handle: record?.handle || "",
    avatar_url: record?.avatar_url || "",
    bio: record?.bio || "",
    languages_taught: record?.languages_taught?.length
      ? record.languages_taught.map((item) => ({ ...item }))
      : [{ language: "", proficiency: "B1" }],
    credentials: Array.isArray(record?.credentials) ? record.credentials.join(", ") : "",
    years_experience: record?.years_experience ?? 0,
    specializations: Array.isArray(record?.specializations) ? record.specializations.join(", ") : "",
    availability: Array.isArray(record?.availability) ? record.availability.join(", ") : "",
    timezone: record?.timezone || "UTC",
    hourly_rate: record?.hourly_rate ?? "",
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useDialogAccessibility(onClose);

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
    teacher: isEdit ? "Edit teacher profile" : "Create teacher profile",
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
      <section ref={dialogRef} className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabIndex="-1">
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
              <div className="admin-form-row">
                <label>Email
                  <input type="email" value={form.email} onChange={update("email")} maxLength={254} autoComplete="email" />
                </label>
                <label>Phone number
                  <input type="tel" value={form.phone_number} onChange={update("phone_number")} maxLength={30} pattern="[+()0-9.\\-\\s]*" autoComplete="tel" />
                </label>
              </div>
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

          {entity === "teacher" && (
            <>
              <div className="admin-form-row">
                <label>Full name
                  <input value={form.full_name} onChange={update("full_name")} maxLength={120} autoComplete="name" required />
                </label>
                <label>Display name
                  <input value={form.display_name} onChange={update("display_name")} maxLength={80} />
                </label>
              </div>
              <div className="admin-form-row">
                <label>Email
                  <input type="email" value={form.email} onChange={update("email")} maxLength={254} required />
                </label>
                <label>Public handle
                  <input value={form.handle} onChange={update("handle")} maxLength={80} placeholder="Generated from display name if blank" />
                </label>
              </div>
              <label>Profile photo / avatar URL
                <input type="url" value={form.avatar_url} onChange={update("avatar_url")} maxLength={1000} placeholder="https://…" />
              </label>
              <label>Bio
                <textarea value={form.bio} onChange={update("bio")} rows="4" maxLength={3000} />
              </label>
              <fieldset className="admin-language-fields">
                <legend>Languages taught and proficiency</legend>
                {form.languages_taught.map((language, index) => (
                  <div className="admin-form-row" key={`language-${index}`}>
                    <label>Language
                      <select
                        value={language.language}
                        onChange={(event) => setForm((current) => ({
                          ...current,
                          languages_taught: current.languages_taught.map((item, itemIndex) => (
                            itemIndex === index ? { ...item, language: event.target.value } : item
                          )),
                        }))}
                        required
                      >
                        <option value="">Select a language</option>
                        {[...new Set([...TEACHING_LANGUAGES, language.language].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                      </select>
                    </label>
                    <label>CEFR / proficiency
                      <select
                        value={language.proficiency}
                        onChange={(event) => setForm((current) => ({
                          ...current,
                          languages_taught: current.languages_taught.map((item, itemIndex) => (
                            itemIndex === index ? { ...item, proficiency: event.target.value } : item
                          )),
                        }))}
                      >
                        {["A1", "A2", "B1", "B2", "C1", "C2", "Native"].map((level) => <option key={level}>{level}</option>)}
                      </select>
                    </label>
                    {form.languages_taught.length > 1 && (
                      <button
                        type="button"
                        className="admin-action-button is-danger"
                        onClick={() => setForm((current) => ({
                          ...current,
                          languages_taught: current.languages_taught.filter((_, itemIndex) => itemIndex !== index),
                        }))}
                        aria-label={`Remove language ${index + 1}`}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  className="admin-action-button"
                  onClick={() => setForm((current) => ({
                    ...current,
                    languages_taught: [...current.languages_taught, { language: "", proficiency: "B1" }],
                  }))}
                >
                  ＋ Add another language
                </button>
              </fieldset>
              <label>Teaching credentials / certifications
                <input value={form.credentials} onChange={update("credentials")} placeholder="TEFL, TESOL, CELTA, DELE, JLPT" />
              </label>
              <div className="admin-form-row">
                <label>Years of experience
                  <input type="number" min="0" max="80" step="1" value={form.years_experience} onChange={update("years_experience")} />
                </label>
                <label>Specializations
                  <input value={form.specializations} onChange={update("specializations")} placeholder="Conversation, grammar, exam prep" />
                </label>
              </div>
              <label>Availability slots
                <input value={form.availability} onChange={update("availability")} placeholder="Mon 09:00-12:00, Wed 14:00-17:00" />
              </label>
              <div className="admin-form-row">
                <label>Timezone
                  <input value={form.timezone} onChange={update("timezone")} maxLength={80} required />
                </label>
                <label>Hourly / session rate (optional)
                  <input type="number" min="0" step="0.01" value={form.hourly_rate} onChange={update("hourly_rate")} />
                </label>
              </div>
              <label>Profile status
                <select value={form.status} onChange={update("status")}>
                  <option value="pending">Pending</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </label>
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
  const dialogRef = useDialogAccessibility(onClose, Boolean(preview));
  if (!preview) return null;
  const { item, url, loading, error } = preview;

  return (
    <div className="admin-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section ref={dialogRef} className="admin-modal admin-preview-modal" role="dialog" aria-modal="true" aria-labelledby="preview-title" tabIndex="-1">
        <header className="admin-modal-header">
          <div>
            <span className="admin-eyebrow">{item.language} · {item.main_category}{item.subcategory ? ` / ${item.subcategory}` : ""} · {item.topic || item.chapter}</span>
            <h2 id="preview-title">{item.title}</h2>
          </div>
          <button type="button" className="admin-icon-button" onClick={onClose} aria-label="Close preview">×</button>
        </header>
        <div className="admin-preview-content">
          {loading && <p className="admin-muted admin-loading-skeleton" role="status">Loading material…</p>}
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

function TeacherPreview({ teacher, onClose }) {
  const dialogRef = useDialogAccessibility(onClose, Boolean(teacher));
  if (!teacher) return null;
  return (
    <div className="admin-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section ref={dialogRef} className="admin-modal admin-teacher-preview" role="dialog" aria-modal="true" aria-labelledby="teacher-preview-title" tabIndex="-1">
        <header className="admin-modal-header">
          <div>
            <span className="admin-eyebrow">LANGUAGE TEACHER · {teacher.status}</span>
            <h2 id="teacher-preview-title">{teacher.display_name || teacher.full_name}</h2>
          </div>
          <button type="button" className="admin-icon-button" onClick={onClose} aria-label="Close teacher profile">×</button>
        </header>
        <div className="admin-teacher-preview-content">
          {teacher.avatar_url ? <img src={teacher.avatar_url} alt="" /> : <span className="admin-teacher-avatar" aria-hidden="true">{(teacher.display_name || teacher.full_name).slice(0, 1)}</span>}
          <p>{teacher.bio || "No biography added."}</p>
          <div className="admin-detail-list">
            <div><span>Full name</span><strong>{teacher.full_name || "—"}</strong></div>
            <div><span>Email</span><strong>{teacher.email || "—"}</strong></div>
            <div><span>Languages</span><strong>{teacher.languages_taught?.map((item) => `${item.language} (${item.proficiency})`).join(", ") || "—"}</strong></div>
            <div><span>Credentials</span><strong>{teacher.credentials?.join(", ") || "—"}</strong></div>
            <div><span>Experience</span><strong>{teacher.years_experience ?? 0} years</strong></div>
            <div><span>Specializations</span><strong>{teacher.specializations?.join(", ") || "—"}</strong></div>
            <div><span>Availability</span><strong>{teacher.availability?.join(", ") || "—"} · {teacher.timezone || "UTC"}</strong></div>
            <div><span>Rate</span><strong>{teacher.hourly_rate == null ? "—" : teacher.hourly_rate}</strong></div>
          </div>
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
  const [teachers, setTeachers] = useState([]);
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
  const [teacherPreview, setTeacherPreview] = useState(null);
  const [accessSubjectType, setAccessSubjectType] = useState("user");
  const [accessSubjectId, setAccessSubjectId] = useState("");
  const [accessPermissions, setAccessPermissions] = useState({});
  const [accessTemplate, setAccessTemplate] = useState("");
  const [accessNotice, setAccessNotice] = useState("");

  const loadAccessControl = useCallback(async (subjectType, subjectId) => {
    if (!subjectId) {
      setAccessPermissions({});
      setAccessTemplate("");
      return;
    }
    const data = await adminRequest(
      `/access-control?subject_type=${encodeURIComponent(subjectType)}&subject_id=${encodeURIComponent(subjectId)}`,
    );
    const base = ACCESS_PRESETS[data.template]
      || ACCESS_PRESETS[subjectType === "teacher" ? "Language Instructor" : "Standard User"];
    setAccessPermissions({ ...base, ...(data.permissions || {}) });
    setAccessTemplate(data.template || "");
  }, []);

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
      teachers: "/teachers",
    }[target];
    if (target === "access") {
      const [userData, teacherData] = await Promise.all([
        adminRequest("/users"),
        adminRequest("/teachers"),
      ]);
      setUsers(userData);
      setTeachers(teacherData);
      const subjects = accessSubjectType === "user" ? userData : teacherData;
      const subjectId = subjects.some((item) => item.id === accessSubjectId)
        ? accessSubjectId
        : subjects[0]?.id || "";
      setAccessSubjectId(subjectId);
      await loadAccessControl(accessSubjectType, subjectId);
      return;
    }
    if (!path) return;
    const data = await adminRequest(path);
    if (target === "users") setUsers(data);
    if (target === "materials") setMaterials(data);
    if (target === "admins") setAdmins(data);
    if (target === "teachers") setTeachers(data);
    return data;
  }, [accessSubjectId, accessSubjectType, loadAccessControl]);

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

  const visibleTeachers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return teachers.filter((teacher) => (
      !query || [
        teacher.full_name,
        teacher.display_name,
        teacher.email,
        teacher.languages_taught?.map((item) => item.language).join(" "),
      ].some((value) => value?.toLowerCase().includes(query))
    ));
  }, [search, teachers]);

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
    if (["users", "materials", "admins", "teachers", "access"].includes(nextSection)) {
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
      teacher: "teachers",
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
      let payload;
      if (entity === "admin") {
        const isEditingSelf = Boolean(record && record.id === getAdminId());
        payload = {
          username: form.username,
          email: form.email,
          phone_number: form.phone_number,
          ...(form.password ? { password: form.password } : {}),
          ...(isEditingSelf && form.password ? { old_password: form.old_password } : {}),
        };
      } else {
        payload = {
          full_name: form.full_name,
          display_name: form.display_name,
          email: form.email,
          handle: form.handle,
          avatar_url: form.avatar_url,
          bio: form.bio,
          languages_taught: form.languages_taught.filter((item) => item.language.trim()),
          credentials: form.credentials.split(",").map((item) => item.trim()).filter(Boolean),
          years_experience: Number(form.years_experience),
          specializations: form.specializations.split(",").map((item) => item.trim()).filter(Boolean),
          availability: form.availability.split(",").map((item) => item.trim()).filter(Boolean),
          timezone: form.timezone,
          hourly_rate: form.hourly_rate === "" ? null : Number(form.hourly_rate),
          status: form.status,
        };
      }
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
    const labels = { user: "user", material: "course material", admin: "administrator", teacher: "teacher" };
    if (!window.confirm(`Delete ${labels[entity]} "${record.name || record.display_name || record.full_name || record.title || record.username}"? This cannot be undone.`)) return;
    const route = { user: "users", material: "materials", admin: "admins", teacher: "teachers" }[entity];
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

  const saveAccessControl = async () => {
    setError("");
    setAccessNotice("");
    try {
      await adminRequest("/access-control", {
        method: "PUT",
        body: JSON.stringify({
          subject_type: accessSubjectType,
          subject_id: accessSubjectId,
          permissions: accessPermissions,
          template: accessTemplate === "Custom"
            ? ""
            : accessTemplate || (accessSubjectType === "teacher" ? "Language Instructor" : "Standard User"),
        }),
      });
      setAccessNotice("Permission overrides saved.");
    } catch (saveError) {
      setError(saveError.message || "Unable to save permission overrides");
    }
  };

  const changeAccessSubject = (type, id) => {
    setAccessSubjectType(type);
    setAccessSubjectId(id);
    setAccessNotice("");
    loadAccessControl(type, id).catch((loadError) => {
      setError(loadError.message || "Unable to load permission overrides");
    });
  };

  const showAccessControl = async (type, id) => {
    setSection("access");
    setAccessSubjectType(type);
    setAccessSubjectId(id);
    setSearch("");
    setMobileNavOpen(false);
    setLoading(true);
    setError("");
    try {
      const [userData, teacherData] = await Promise.all([
        adminRequest("/users"),
        adminRequest("/teachers"),
      ]);
      setUsers(userData);
      setTeachers(teacherData);
      const subjects = type === "user" ? userData : teacherData;
      const subjectId = id || subjects[0]?.id || "";
      setAccessSubjectId(subjectId);
      await loadAccessControl(type, subjectId);
    } catch (loadError) {
      setError(loadError.message || "Unable to load access-control data");
    } finally {
      setLoading(false);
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
                {loading ? <p className="admin-empty admin-loading-skeleton" role="status">Loading activity…</p> : activity.length === 0 ? (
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
                  {loading && <p className="admin-empty admin-loading-skeleton" role="status">Loading users…</p>}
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

                    {loading ? <p className="admin-empty admin-loading-skeleton" role="status">Loading learning materials…</p> : workspaceMaterials.length === 0 ? (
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

                  {loading ? <p className="admin-empty admin-loading-skeleton" role="status">Loading learning materials…</p> : (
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

          {section === "teachers" && (
            <section className="admin-management">
              <div className="admin-page-heading admin-heading-with-action">
                <div><span className="admin-eyebrow">LANGUAGE PROGRAM</span><h1>Teachers</h1><p>Manage instructor profiles, teaching availability, and directory access.</p></div>
                <button type="button" className="admin-button admin-button-primary" onClick={() => openNewRecord("teacher")}>＋ Add teacher</button>
              </div>
              <div className="admin-panel">
                <div className="admin-table-toolbar">
                  <div><h2>Teacher directory <span className="admin-count">{visibleTeachers.length}</span></h2></div>
                  <input className="admin-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search teachers or languages" aria-label="Search teachers" />
                </div>
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead><tr><th>Teacher</th><th>Languages / level</th><th>Experience</th><th>Status</th><th>Actions</th></tr></thead>
                    <tbody>{visibleTeachers.map((teacher) => (
                      <tr key={teacher.id}>
                        <td><strong className="admin-table-primary">{teacher.display_name || teacher.full_name}</strong><span className="admin-table-subtext">{teacher.email || "—"}</span></td>
                        <td>{teacher.languages_taught?.map((item) => `${item.language} · ${item.proficiency}`).join(", ") || "—"}</td>
                        <td>{teacher.years_experience ?? 0} years</td>
                        <td><span className={`admin-status-badge ${teacher.status === "active" ? "is-published" : ""}`}>{teacher.status}</span></td>
                        <td><div className="admin-row-actions">
                          <button type="button" className="admin-action-button" onClick={() => setTeacherPreview(teacher)}>Preview</button>
                          <button type="button" className="admin-action-button" onClick={() => openEditRecord("teacher", teacher)}>Edit</button>
                          <button type="button" className="admin-action-button" onClick={() => showAccessControl("teacher", teacher.id)}>Permissions</button>
                          <button type="button" className="admin-action-button is-danger" onClick={() => handleDelete("teacher", teacher)}>Delete</button>
                        </div></td>
                      </tr>
                    ))}</tbody>
                  </table>
                  {!loading && visibleTeachers.length === 0 && <p className="admin-empty">No teachers match your search.</p>}
                  {loading && <p className="admin-empty admin-loading-skeleton" role="status">Loading teachers…</p>}
                </div>
              </div>
            </section>
          )}

          {section === "access" && (
            <section className="admin-management">
              <div className="admin-page-heading">
                <div><span className="admin-eyebrow">PERMISSIONS</span><h1>Access Control</h1><p>Apply a role preset, then customize permissions for an individual user or teacher.</p></div>
              </div>
              <div className="admin-panel admin-access-panel">
                <div className="admin-access-toolbar">
                  <label>Subject type
                    <select
                      value={accessSubjectType}
                      onChange={(event) => {
                        const type = event.target.value;
                        const subjects = type === "user" ? users : teachers;
                        changeAccessSubject(type, subjects[0]?.id || "");
                      }}
                    >
                      <option value="user">User</option>
                      <option value="teacher">Teacher</option>
                    </select>
                  </label>
                  <label>{accessSubjectType === "user" ? "User" : "Teacher"}
                    <select
                      value={accessSubjectId}
                      onChange={(event) => changeAccessSubject(accessSubjectType, event.target.value)}
                    >
                      <option value="">Select a {accessSubjectType}</option>
                      {(accessSubjectType === "user" ? users : teachers).map((subject) => (
                        <option key={subject.id} value={subject.id}>
                          {accessSubjectType === "user"
                            ? `${subject.name || subject.email} · ${subject.email || subject.id}`
                            : `${subject.display_name || subject.full_name} · ${subject.email}`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>Preset
                    <select
                      value={accessTemplate || "base"}
                      onChange={(event) => {
                        const template = event.target.value === "base"
                          ? (accessSubjectType === "teacher" ? "Language Instructor" : "Standard User")
                          : event.target.value;
                        setAccessTemplate(template);
                        setAccessNotice("");
                        setAccessPermissions({ ...ACCESS_PRESETS[template] });
                      }}
                    >
                      <option value="base">Base role defaults</option>
                      <option value="Custom" disabled>Custom overrides</option>
                      {Object.keys(ACCESS_PRESETS).map((template) => <option key={template}>{template}</option>)}
                    </select>
                  </label>
                </div>
                <div className="admin-permission-list">
                  {PERMISSIONS.map((permission) => (
                    <label className="admin-permission-row" key={permission.id}>
                      <span><strong>{permission.label}</strong><small>{permission.description}</small><code>{permission.id}</code></span>
                      <input
                        type="checkbox"
                        checked={Boolean(accessPermissions[permission.id])}
                        disabled={!accessSubjectId || loading}
                        title={!accessSubjectId ? "Select a user or teacher first" : permission.description}
                        onChange={(event) => {
                          setAccessTemplate("Custom");
                          setAccessNotice("");
                          setAccessPermissions((current) => ({
                            ...current,
                            [permission.id]: event.target.checked,
                          }));
                        }}
                        aria-label={`${permission.label} permission`}
                      />
                    </label>
                  ))}
                </div>
                {accessNotice && <p className="admin-success-note" role="status">{accessNotice}</p>}
                <div className="admin-access-footer">
                  <p className="admin-form-note">Overrides are audited with the saving administrator and timestamp. Base role permissions remain the fallback for unspecified permissions.</p>
                  <button type="button" className="admin-button admin-button-primary" onClick={saveAccessControl} disabled={!accessSubjectId || loading}>Save permissions</button>
                </div>
              </div>
            </section>
          )}

          {section === "admins" && (
            <section className="admin-management">
              <div className="admin-page-heading admin-heading-with-action"><div><span className="admin-eyebrow">ACCESS CONTROL</span><h1>Administrators</h1><p>Only authenticated administrators can manage these accounts.</p></div><button type="button" className="admin-button admin-button-primary" onClick={() => openNewRecord("admin")}>＋ Add administrator</button></div>
              <div className="admin-panel">
                <div className="admin-table-toolbar"><div><h2>Active administrators <span className="admin-count">{visibleAdmins.length}</span></h2></div><input className="admin-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search administrators" aria-label="Search administrators" /></div>
                <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Administrator</th><th>Email</th><th>Phone Number</th><th>Role</th><th>Added</th><th>Actions</th></tr></thead>
                  <tbody>{visibleAdmins.map((item) => <tr key={item.id}><td><strong className="admin-table-primary">{item.username}</strong>{item.id === getAdminId() && <span className="admin-you-label">You</span>}</td><td>{item.email || "-"}</td><td>{item.phone_number || "-"}</td><td><span className="admin-type-badge admin-role-badge">{item.role}</span></td><td>{formatDate(item.created_at)}</td><td><div className="admin-row-actions"><button type="button" className="admin-action-button" onClick={() => openEditRecord("admin", item)}>Edit</button><button type="button" className="admin-action-button is-danger" onClick={() => handleDelete("admin", item)}>Delete</button></div></td></tr>)}</tbody>
                </table>{!loading && visibleAdmins.length === 0 && <p className="admin-empty">No administrators found.</p>}{loading && <p className="admin-empty admin-loading-skeleton" role="status">Loading administrators…</p>}</div>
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
      <TeacherPreview teacher={teacherPreview} onClose={() => setTeacherPreview(null)} />
    </div>
  );
}

export default AdminDashboard;