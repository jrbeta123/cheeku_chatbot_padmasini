import logging
import math
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from functools import wraps
from pathlib import Path

import jwt
from bson import ObjectId
from flask import Blueprint, current_app, jsonify, request, send_from_directory
from pymongo.errors import DuplicateKeyError, PyMongoError
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.utils import secure_filename


logger = logging.getLogger(__name__)

MATERIAL_EXTENSIONS = {
    "video": {"mp4", "webm", "mov", "m4v"},
    "pdf": {"pdf"},
    "image": {"png", "jpg", "jpeg", "gif", "webp"},
}

ACCESS_PERMISSION_PRESETS = {
    "Read-Only Learner": {
        "chat.use": False, "chat.history": True, "materials.view": True, "materials.upload": False,
        "subjects.manage": False, "teachers.view": True, "teachers.edit": False, "users.view": False,
        "reports.export": False,
    },
    "Standard User": {
        "chat.use": True, "chat.history": True, "materials.view": True, "materials.upload": False,
        "subjects.manage": False, "teachers.view": True, "teachers.edit": False, "users.view": False,
        "reports.export": False,
    },
    "Language Instructor": {
        "chat.use": True, "chat.history": True, "materials.view": True, "materials.upload": True,
        "subjects.manage": False, "teachers.view": True, "teachers.edit": False, "users.view": False,
        "reports.export": False,
    },
    "Content Moderator": {
        "chat.use": True, "chat.history": True, "materials.view": True, "materials.upload": True,
        "subjects.manage": True, "teachers.view": True, "teachers.edit": True, "users.view": True,
        "reports.export": True,
    },
}

ACCESS_PERMISSION_NAMES = set(next(iter(ACCESS_PERMISSION_PRESETS.values())))


def _isoformat(value):
    if isinstance(value, datetime):
        return value.isoformat()
    return value


def _object_id(value):
    if not ObjectId.is_valid(value):
        return None
    return ObjectId(value)


def _valid_phone_number(value):
    digits = re.sub(r"\D", "", value)
    return (
        bool(re.fullmatch(r"\+?[0-9().\-\s]+", value))
        and value.count("(") == value.count(")")
        and 7 <= len(digits) <= 15
    )


def _admin_json(admin):
    return {
        "id": str(admin["_id"]),
        "username": admin["username"],
        "email": admin.get("email", ""),
        "phone_number": admin.get("phone_number", ""),
        "role": admin.get("role", "ADMIN"),
        "created_at": _isoformat(admin.get("created_at")),
    }


def _teacher_json(teacher):
    return {
        "id": str(teacher["_id"]),
        "full_name": teacher.get("full_name", ""),
        "display_name": teacher.get("display_name", ""),
        "email": teacher.get("email", ""),
        "handle": teacher.get("handle", ""),
        "avatar_url": teacher.get("avatar_url", ""),
        "bio": teacher.get("bio", ""),
        "languages_taught": teacher.get("languages_taught", []),
        "credentials": teacher.get("credentials", []),
        "years_experience": teacher.get("years_experience", 0),
        "specializations": teacher.get("specializations", []),
        "availability": teacher.get("availability", []),
        "timezone": teacher.get("timezone", "UTC"),
        "hourly_rate": teacher.get("hourly_rate"),
        "status": teacher.get("status", "pending"),
        "created_at": _isoformat(teacher.get("created_at")),
        "updated_at": _isoformat(teacher.get("updated_at")),
    }


def _user_json(user):
    created_at = user.get("created_at")
    if not created_at and isinstance(user.get("_id"), ObjectId):
        created_at = user["_id"].generation_time

    return {
        "id": str(user["_id"]),
        "name": user.get("name") or user.get("login_id", ""),
        "email": user.get("email", ""),
        "registration_date": _isoformat(created_at),
    }


def _material_json(material):
    return {
        "id": str(material["_id"]),
        "title": material.get("title", ""),
        "type": material.get("type", ""),
        "chapter": material.get("chapter", ""),
        "description": material.get("description", ""),
        "content": material.get("content", ""),
        "language": material.get("language", "Hindi"),
        "main_category": material.get("main_category", ""),
        "subcategory": material.get("subcategory", ""),
        "topic": material.get("topic", ""),
        "difficulty": material.get("difficulty", "Beginner"),
        "display_order": material.get("display_order", 0),
        "learning_objectives": material.get("learning_objectives", ""),
        "tags": material.get("tags", []),
        "reference_material": material.get("reference_material", ""),
        "status": material.get("status", "draft"),
        "content_items": material.get("content_items", []),
        "created_by": str(material.get("created_by", "")),
        "updated_by": str(material.get("updated_by", "")),
        "file_name": material.get("file_name", ""),
        "file_size": material.get("file_size"),
        "content_type": material.get("content_type", ""),
        "file_url": (
            f"/api/admin/materials/{material['_id']}/file"
            if material.get("storage_key")
            else ""
        ),
        "created_at": _isoformat(material.get("created_at")),
        "updated_at": _isoformat(material.get("updated_at")),
    }


def create_admin_blueprint(
    admins,
    jwt_secret,
    users,
    materials,
    chats,
    upload_directory,
    teachers=None,
    access_overrides=None,
):
    admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")

    @admin_bp.errorhandler(PyMongoError)
    def handle_database_error(error):
        logger.exception("Admin API database operation failed", exc_info=error)
        return jsonify({"message": "A database operation failed"}), 503

    @admin_bp.errorhandler(DuplicateKeyError)
    def handle_duplicate_key(error):
        return jsonify({"message": "That value is already in use"}), 409

    def admin_required(handler):
        @wraps(handler)
        def decorated(*args, **kwargs):
            auth_header = request.headers.get("Authorization", "")
            if not auth_header.startswith("Bearer "):
                return jsonify({"message": "Admin token required"}), 401

            try:
                payload = jwt.decode(
                    auth_header.split(" ", 1)[1],
                    jwt_secret,
                    algorithms=["HS256"],
                    options={"require": ["exp", "iat", "sub", "role", "type"]},
                )
                if payload.get("role") != "ADMIN" or payload.get("type") != "admin":
                    return jsonify({"message": "Admin access denied"}), 403
                admin_id = _object_id(payload["sub"])
                if admin_id is None:
                    return jsonify({"message": "Invalid admin token"}), 401
                admin = admins.find_one({
                    "_id": admin_id,
                    "role": "ADMIN",
                    "is_active": True,
                })
                if not admin:
                    return jsonify({"message": "Admin account unavailable"}), 403
            except jwt.ExpiredSignatureError:
                return jsonify({"message": "Admin token expired"}), 401
            except (jwt.InvalidTokenError, ValueError, TypeError, KeyError):
                return jsonify({"message": "Invalid admin token"}), 401

            return handler(admin, *args, **kwargs)

        return decorated

    @admin_bp.route("/login", methods=["POST"])
    def admin_login():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"message": "A JSON request body is required"}), 400

        username = data.get("username", "")
        password = data.get("password", "")
        if not isinstance(username, str) or not isinstance(password, str):
            return jsonify({"message": "Username and password are required"}), 400
        username = username.strip()
        if not username or not password:
            return jsonify({"message": "Username and password are required"}), 400

        admin = admins.find_one({
            "username": username,
            "role": "ADMIN",
            "is_active": True,
        })
        if not admin or not check_password_hash(admin.get("password_hash", ""), password):
            return jsonify({"message": "Invalid admin credentials"}), 401

        now = datetime.now(timezone.utc)
        token = jwt.encode(
            {
                "sub": str(admin["_id"]),
                "username": admin["username"],
                "role": "ADMIN",
                "type": "admin",
                "iat": now,
                "exp": now + timedelta(hours=8),
            },
            jwt_secret,
            algorithm="HS256",
        )
        return jsonify({
            "message": "Admin login successful",
            "token": token,
            "admin": _admin_json(admin),
        }), 200

    @admin_bp.route("/me", methods=["GET"])
    @admin_required
    def admin_me(admin):
        return jsonify({"authenticated": True, "admin": _admin_json(admin)}), 200

    @admin_bp.route("/dashboard", methods=["GET"])
    @admin_required
    def admin_dashboard(admin):
        activity = []
        for user in users.find().sort("created_at", -1).limit(5):
            summary = _user_json(user)
            activity.append({
                "type": "user",
                "description": f"{summary['name'] or summary['email']} registered",
                "created_at": summary["registration_date"],
            })
        for material in materials.find().sort("created_at", -1).limit(5):
            activity.append({
                "type": "material",
                "description": f"Learning material added: {material.get('title', 'Untitled')}",
                "created_at": _isoformat(material.get("created_at")),
            })
        for chat in chats.find().sort("timestamp", -1).limit(5):
            activity.append({
                "type": "chat",
                "description": "A Cheeku conversation took place",
                "created_at": _isoformat(chat.get("timestamp")),
            })
        activity.sort(
            key=lambda item: item.get("created_at") or "",
            reverse=True,
        )

        return jsonify({
            "username": admin["username"],
            "statistics": {
                "total_users": users.count_documents({}),
                "total_materials": materials.count_documents({}),
                "total_admins": admins.count_documents({
                    "role": "ADMIN",
                    "is_active": True,
                }),
            },
            "recent_activity": activity[:8],
        }), 200

    @admin_bp.route("/users", methods=["GET"])
    @admin_required
    def list_users(admin):
        search = request.args.get("search", "").strip()
        query = {}
        if search:
            pattern = re.escape(search)
            query["$or"] = [
                {"login_id": {"$regex": pattern, "$options": "i"}},
                {"name": {"$regex": pattern, "$options": "i"}},
                {"email": {"$regex": pattern, "$options": "i"}},
            ]
        result = [
            _user_json(user)
            for user in users.find(query).sort("created_at", -1)
        ]
        return jsonify(result), 200

    @admin_bp.route("/users/<user_id>", methods=["GET"])
    @admin_required
    def get_user(admin, user_id):
        parsed_id = _object_id(user_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid user ID"}), 400
        user = users.find_one({"_id": parsed_id})
        if not user:
            return jsonify({"message": "User not found"}), 404
        return jsonify(_user_json(user)), 200

    @admin_bp.route("/users/<user_id>", methods=["DELETE"])
    @admin_required
    def delete_user(admin, user_id):
        parsed_id = _object_id(user_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid user ID"}), 400
        result = users.delete_one({"_id": parsed_id})
        if not result.deleted_count:
            return jsonify({"message": "User not found"}), 404
        if access_overrides is not None:
            access_overrides.delete_one({
                "subject_type": "user",
                "subject_id": str(parsed_id),
            })
        return jsonify({"message": "User deleted"}), 200

    def read_material_payload(material=None):
        if request.files or request.form:
            return request.form, request.files.get("file")
        data = request.get_json(silent=True)
        return (data if isinstance(data, dict) else None), None

    def validate_material(payload, uploaded_file, existing=None):
        if not isinstance(payload, dict) and not hasattr(payload, "get"):
            return None, "A JSON or multipart request body is required"
        title = payload.get("title", existing.get("title", "") if existing else "")
        kind = payload.get("type", existing.get("type", "") if existing else "")
        chapter = payload.get("chapter", existing.get("chapter", "") if existing else "")
        description = payload.get(
            "description",
            existing.get("description", "") if existing else "",
        )
        content = payload.get("content", existing.get("content", "") if existing else "")
        language = payload.get("language", existing.get("language", "Hindi") if existing else "Hindi")
        main_category = payload.get("main_category", existing.get("main_category", "") if existing else "")
        subcategory = payload.get("subcategory", existing.get("subcategory", "") if existing else "")
        topic = payload.get("topic", existing.get("topic", "") if existing else "")
        difficulty = payload.get("difficulty", existing.get("difficulty", "Beginner") if existing else "Beginner")
        learning_objectives = payload.get("learning_objectives", existing.get("learning_objectives", "") if existing else "")
        tags = payload.get("tags", existing.get("tags", []) if existing else [])
        reference_material = payload.get("reference_material", existing.get("reference_material", "") if existing else "")
        status = payload.get("status", existing.get("status", "draft") if existing else "draft")
        display_order = payload.get("display_order", existing.get("display_order", 0) if existing else 0)

        if not all(isinstance(value, str) for value in (title, kind, chapter, description, content)):
            return None, "Material fields must be text"
        title = title.strip()
        kind = kind.strip().lower()
        chapter = chapter.strip()
        try:
            display_order = int(display_order)
        except (TypeError, ValueError):
            return None, "Display order must be a whole number"
        if isinstance(tags, str):
            tags = [tag.strip() for tag in tags.split(",") if tag.strip()]
        if not isinstance(tags, list) or not all(isinstance(tag, str) for tag in tags):
            return None, "Tags must be a list or comma-separated text"
        if not all(isinstance(value, str) for value in (
            language, main_category, subcategory, topic, difficulty,
            learning_objectives, reference_material, status,
        )):
            return None, "Course fields must be text"
        language = language.strip()
        main_category = main_category.strip()
        subcategory = subcategory.strip()
        topic = topic.strip()
        difficulty = difficulty.strip()
        status = status.strip().lower()
        if language != "Hindi":
            return None, "The initial course module supports Hindi only"
        if main_category not in {"Grammar", "Reading Comprehension"}:
            return None, "Main category must be Grammar or Reading Comprehension"
        if main_category == "Reading Comprehension" and subcategory not in {"Anuchhed", "Gadya"}:
            return None, "Reading Comprehension requires Anuchhed or Gadya"
        if main_category == "Grammar":
            subcategory = ""
        if difficulty not in {"Beginner", "Intermediate", "Advanced"}:
            return None, "Difficulty must be Beginner, Intermediate, or Advanced"
        if status not in {"draft", "published"}:
            return None, "Publication status must be draft or published"
        if not title or len(title) > 200:
            return None, "Title must be between 1 and 200 characters"
        if kind not in {"video", "pdf", "image", "text", "rich_text"}:
            return None, "Material type must be video, pdf, image, text, or rich_text"
        if not topic or len(topic) > 150:
            return None, "Topic or chapter name must be between 1 and 150 characters"
        if len(description) > 2000:
            return None, "Description cannot exceed 2000 characters"
        if kind in {"text", "rich_text"} and not content.strip():
            return None, "Text or rich text materials require content"

        changes = {
            "title": title,
            "type": kind,
            "chapter": topic,
            "description": description.strip(),
            "content": content,
            "language": language,
            "main_category": main_category,
            "subcategory": subcategory,
            "topic": topic,
            "difficulty": difficulty,
            "display_order": display_order,
            "learning_objectives": learning_objectives.strip(),
            "tags": tags[:30],
            "reference_material": reference_material.strip(),
            "status": status,
        }
        if existing and existing.get("storage_key") and kind == "text":
            changes["_remove_file"] = True
        if uploaded_file and uploaded_file.filename:
            if kind in {"text", "rich_text"}:
                return None, "Text materials cannot include a file"
            safe_name = secure_filename(uploaded_file.filename)
            extension = Path(safe_name).suffix.lower().lstrip(".")
            if extension not in MATERIAL_EXTENSIONS[kind]:
                return None, f"Unsupported file extension for {kind} materials"
            if kind == "video" and not uploaded_file.mimetype.startswith("video/"):
                return None, "Uploaded file must be a video"
            if kind == "image" and not uploaded_file.mimetype.startswith("image/"):
                return None, "Uploaded file must be an image"
            if kind == "pdf" and uploaded_file.mimetype != "application/pdf":
                return None, "Uploaded file must be a PDF"
            changes["_uploaded_file"] = uploaded_file
            changes["_safe_name"] = safe_name
        elif kind not in {"text", "rich_text"} and not (existing and existing.get("storage_key")):
            return None, f"Upload a file for {kind} materials"
        elif kind in {"text", "rich_text"}:
            changes["content"] = content.strip()
        elif existing and existing.get("type") != kind:
            return None, "Upload a replacement file when changing the material type"
        return changes, None

    def save_material_file(changes):
        uploaded_file = changes.pop("_uploaded_file", None)
        safe_name = changes.pop("_safe_name", "")
        if not uploaded_file:
            return None
        extension = Path(safe_name).suffix.lower()
        storage_key = f"{uuid.uuid4().hex}{extension}"
        Path(upload_directory).mkdir(parents=True, exist_ok=True)
        uploaded_file.stream.seek(0, os.SEEK_END)
        file_size = uploaded_file.stream.tell()
        uploaded_file.stream.seek(0)
        uploaded_file.save(os.path.join(upload_directory, storage_key))
        changes["storage_key"] = storage_key
        changes["file_name"] = safe_name
        changes["file_size"] = file_size
        changes["content_type"] = uploaded_file.mimetype
        changes.pop("_remove_file", None)
        return storage_key

    def remove_stored_file(storage_key):
        if storage_key:
            path = Path(upload_directory) / storage_key
            try:
                path.unlink(missing_ok=True)
            except OSError:
                logger.exception("Unable to remove learning material file")

    @admin_bp.route("/materials", methods=["GET"])
    @admin_required
    def list_materials(admin):
        query = {}
        chapter = request.args.get("chapter", "").strip()
        if chapter:
            query["chapter"] = {"$regex": re.escape(chapter), "$options": "i"}
        search = request.args.get("search", "").strip()
        if search:
            pattern = re.escape(search)
            query["$or"] = [
                {"title": {"$regex": pattern, "$options": "i"}},
                {"chapter": {"$regex": pattern, "$options": "i"}},
                {"description": {"$regex": pattern, "$options": "i"}},
            ]
        return jsonify([
            _material_json(item)
            for item in materials.find(query).sort("created_at", -1)
        ]), 200

    @admin_bp.route("/materials", methods=["POST"])
    @admin_required
    def create_material(admin):
        payload, uploaded_file = read_material_payload()
        changes, error = validate_material(payload, uploaded_file)
        if error:
            return jsonify({"message": error}), 400
        changes["created_at"] = datetime.now(timezone.utc)
        changes["updated_at"] = changes["created_at"]
        changes["created_by"] = admin["_id"]
        changes["updated_by"] = admin["_id"]
        changes["content_items"] = [{
            "type": changes["type"],
            "content": changes.get("content", ""),
            "file_name": "",
        }]
        storage_key = None
        try:
            storage_key = save_material_file(changes)
            changes.pop("_remove_file", None)
            changes["content_items"] = [{
                "type": changes["type"],
                "content": changes.get("content", ""),
                "file_name": changes.get("file_name", ""),
            }]
            result = materials.insert_one(changes)
        except Exception:
            remove_stored_file(storage_key)
            raise
        changes["_id"] = result.inserted_id
        return jsonify(_material_json(changes)), 201

    @admin_bp.route("/materials/<material_id>", methods=["GET"])
    @admin_required
    def get_material(admin, material_id):
        parsed_id = _object_id(material_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid material ID"}), 400
        material = materials.find_one({"_id": parsed_id})
        if not material:
            return jsonify({"message": "Learning material not found"}), 404
        return jsonify(_material_json(material)), 200

    @admin_bp.route("/materials/<material_id>", methods=["PATCH"])
    @admin_required
    def update_material(admin, material_id):
        parsed_id = _object_id(material_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid material ID"}), 400
        material = materials.find_one({"_id": parsed_id})
        if not material:
            return jsonify({"message": "Learning material not found"}), 404
        payload, uploaded_file = read_material_payload()
        changes, error = validate_material(payload, uploaded_file, material)
        if error:
            return jsonify({"message": error}), 400

        previous_key = material.get("storage_key")
        changes["updated_at"] = datetime.now(timezone.utc)
        changes["updated_by"] = admin["_id"]
        new_key = None
        try:
            new_key = save_material_file(changes)
            remove_file = changes.pop("_remove_file", False)
            update = {"$set": changes}
            if remove_file:
                update["$unset"] = {
                    "storage_key": "",
                    "file_name": "",
                    "file_size": "",
                    "content_type": "",
                }
            materials.update_one({"_id": parsed_id}, update)
        except Exception:
            remove_stored_file(new_key)
            raise
        if previous_key and (new_key or remove_file):
            remove_stored_file(previous_key)
        material.update(changes)
        material["content_items"] = [{
            "type": material.get("type", ""),
            "content": material.get("content", ""),
            "file_name": material.get("file_name", ""),
        }]
        materials.update_one(
            {"_id": parsed_id},
            {"$set": {"content_items": material["content_items"]}},
        )
        if remove_file:
            material.pop("storage_key", None)
            material.pop("file_name", None)
            material.pop("file_size", None)
            material.pop("content_type", None)
        return jsonify(_material_json(material)), 200

    @admin_bp.route("/materials/<material_id>/file", methods=["GET"])
    @admin_required
    def get_material_file(admin, material_id):
        parsed_id = _object_id(material_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid material ID"}), 400
        material = materials.find_one({"_id": parsed_id})
        if not material or not material.get("storage_key"):
            return jsonify({"message": "Material file not found"}), 404
        return send_from_directory(
            upload_directory,
            material["storage_key"],
            as_attachment=False,
            download_name=material.get("file_name") or material["storage_key"],
        )

    @admin_bp.route("/materials/<material_id>/publish", methods=["PATCH"])
    @admin_required
    def publish_material(admin, material_id):
        parsed_id = _object_id(material_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid material ID"}), 400
        data = request.get_json(silent=True) or {}
        status = data.get("status", "")
        if status not in {"draft", "published"}:
            return jsonify({"message": "Status must be draft or published"}), 400
        result = materials.update_one(
            {"_id": parsed_id},
            {"$set": {
                "status": status,
                "updated_at": datetime.now(timezone.utc),
                "updated_by": admin["_id"],
            }},
        )
        if not result.matched_count:
            return jsonify({"message": "Learning material not found"}), 404
        material = materials.find_one({"_id": parsed_id})
        return jsonify(_material_json(material)), 200

    @admin_bp.route("/materials/<material_id>", methods=["DELETE"])
    @admin_required
    def delete_material(admin, material_id):
        parsed_id = _object_id(material_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid material ID"}), 400
        material = materials.find_one({"_id": parsed_id})
        if not material:
            return jsonify({"message": "Learning material not found"}), 404
        materials.delete_one({"_id": parsed_id})
        remove_stored_file(material.get("storage_key"))
        return jsonify({"message": "Learning material deleted"}), 200

    def validate_teacher_payload(payload, existing=None):
        if not isinstance(payload, dict):
            return None, "A JSON request body is required"

        def field(name, default=""):
            return payload.get(name, existing.get(name, default) if existing else default)

        full_name = field("full_name")
        display_name = field("display_name")
        email = field("email")
        avatar_url = field("avatar_url")
        bio = field("bio")
        timezone_name = field("timezone", "UTC")
        status = field("status", "pending")
        if not all(isinstance(value, str) for value in (
            full_name, display_name, email, avatar_url, bio, timezone_name, status,
        )):
            return None, "Teacher profile fields must be text"

        full_name = full_name.strip()
        display_name = display_name.strip() or full_name
        email = email.strip().lower()
        avatar_url = avatar_url.strip()
        bio = bio.strip()
        timezone_name = timezone_name.strip()
        status = status.strip().lower()
        if not full_name or len(full_name) > 120:
            return None, "Full name must be between 1 and 120 characters"
        if len(display_name) > 80:
            return None, "Display name cannot exceed 80 characters"
        if len(email) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            return None, "A valid teacher email address is required"
        if avatar_url and (
            len(avatar_url) > 1000
            or not re.match(r"^https?://[^/\s]+", avatar_url, re.IGNORECASE)
        ):
            return None, "Avatar URL must be a valid HTTP or HTTPS URL"
        if len(bio) > 3000:
            return None, "Bio cannot exceed 3000 characters"
        if not timezone_name or len(timezone_name) > 80:
            return None, "Timezone must be between 1 and 80 characters"
        if status not in {"active", "pending", "suspended"}:
            return None, "Teacher status must be active, pending, or suspended"

        languages = field("languages_taught", [])
        if not isinstance(languages, list) or not languages:
            return None, "At least one language and proficiency level is required"
        normalized_languages = []
        levels = {"A1", "A2", "B1", "B2", "C1", "C2", "Native"}
        for language in languages:
            if not isinstance(language, dict):
                return None, "Languages must include a language and proficiency level"
            name = language.get("language", language.get("name", ""))
            level = language.get("proficiency", "")
            if not isinstance(name, str) or not isinstance(level, str):
                return None, "Language names and proficiency levels must be text"
            name = name.strip()
            level = level.strip()
            if not name or len(name) > 60 or level not in levels:
                return None, "Each language requires a name and a CEFR level from A1 to C2 or Native"
            normalized_languages.append({"language": name, "proficiency": level})

        list_fields = ("credentials", "specializations", "availability")
        normalized_lists = {}
        for name in list_fields:
            value = field(name, [])
            if isinstance(value, str):
                value = [item.strip() for item in value.split(",") if item.strip()]
            if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
                return None, f"{name.replace('_', ' ').capitalize()} must be a list of text values"
            if any(len(item.strip()) > 120 for item in value):
                return None, f"{name.replace('_', ' ').capitalize()} entries cannot exceed 120 characters"
            normalized_lists[name] = [item.strip() for item in value if item.strip()][:50]

        experience = field("years_experience", 0)
        if isinstance(experience, bool):
            return None, "Years of experience must be a whole number from 0 to 80"
        if isinstance(experience, float) and not experience.is_integer():
            return None, "Years of experience must be a whole number from 0 to 80"
        try:
            experience = int(experience)
        except (TypeError, ValueError):
            return None, "Years of experience must be a whole number from 0 to 80"
        if not 0 <= experience <= 80:
            return None, "Years of experience must be a whole number from 0 to 80"

        rate = field("hourly_rate")
        if rate in ("", None):
            rate = None
        else:
            if isinstance(rate, bool):
                return None, "Hourly/session rate must be a non-negative number"
            try:
                rate = float(rate)
            except (TypeError, ValueError):
                return None, "Hourly/session rate must be a non-negative number"
            if not math.isfinite(rate) or rate < 0:
                return None, "Hourly/session rate must be a non-negative number"

        handle = payload.get("handle", existing.get("handle", "") if existing else "")
        if not isinstance(handle, str):
            return None, "Teacher handle must be text"
        handle = re.sub(r"[^a-z0-9]+", "-", (handle.strip() or display_name).lower()).strip("-")
        if not handle or len(handle) > 80:
            return None, "Teacher handle must be between 1 and 80 characters"

        return {
            "full_name": full_name,
            "display_name": display_name,
            "email": email,
            "handle": handle,
            "avatar_url": avatar_url,
            "bio": bio,
            "languages_taught": normalized_languages,
            "credentials": normalized_lists["credentials"],
            "years_experience": experience,
            "specializations": normalized_lists["specializations"],
            "availability": normalized_lists["availability"],
            "timezone": timezone_name,
            "hourly_rate": rate,
            "status": status,
        }, None

    def teacher_collection():
        if teachers is None:
            raise RuntimeError("Teacher collection is not configured")
        return teachers

    @admin_bp.route("/teachers", methods=["GET"])
    @admin_required
    def list_teachers(admin):
        search = request.args.get("search", "").strip()
        query = {}
        if search:
            pattern = re.escape(search)
            query["$or"] = [
                {"full_name": {"$regex": pattern, "$options": "i"}},
                {"display_name": {"$regex": pattern, "$options": "i"}},
                {"email": {"$regex": pattern, "$options": "i"}},
                {"languages_taught.language": {"$regex": pattern, "$options": "i"}},
            ]
        return jsonify([
            _teacher_json(item)
            for item in teacher_collection().find(query).sort("created_at", -1)
        ]), 200

    @admin_bp.route("/teachers", methods=["POST"])
    @admin_required
    def create_teacher(admin):
        changes, error = validate_teacher_payload(request.get_json(silent=True))
        if error:
            return jsonify({"message": error}), 400
        now = datetime.now(timezone.utc)
        changes.update({"created_at": now, "updated_at": now})
        result = teacher_collection().insert_one(changes)
        changes["_id"] = result.inserted_id
        return jsonify(_teacher_json(changes)), 201

    @admin_bp.route("/teachers/<teacher_id>", methods=["GET"])
    @admin_required
    def get_teacher(admin, teacher_id):
        parsed_id = _object_id(teacher_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid teacher ID"}), 400
        teacher = teacher_collection().find_one({"_id": parsed_id})
        if not teacher:
            return jsonify({"message": "Teacher not found"}), 404
        return jsonify(_teacher_json(teacher)), 200

    @admin_bp.route("/teachers/<teacher_id>", methods=["PATCH"])
    @admin_required
    def update_teacher(admin, teacher_id):
        parsed_id = _object_id(teacher_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid teacher ID"}), 400
        teacher = teacher_collection().find_one({"_id": parsed_id})
        if not teacher:
            return jsonify({"message": "Teacher not found"}), 404
        changes, error = validate_teacher_payload(request.get_json(silent=True), teacher)
        if error:
            return jsonify({"message": error}), 400
        changes["updated_at"] = datetime.now(timezone.utc)
        teacher_collection().update_one({"_id": parsed_id}, {"$set": changes})
        teacher.update(changes)
        return jsonify(_teacher_json(teacher)), 200

    @admin_bp.route("/teachers/<teacher_id>", methods=["DELETE"])
    @admin_required
    def delete_teacher(admin, teacher_id):
        parsed_id = _object_id(teacher_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid teacher ID"}), 400
        result = teacher_collection().delete_one({"_id": parsed_id})
        if not result.deleted_count:
            return jsonify({"message": "Teacher not found"}), 404
        if access_overrides is not None:
            access_overrides.delete_one({
                "subject_type": "teacher",
                "subject_id": str(parsed_id),
            })
        return jsonify({"message": "Teacher deleted"}), 200

    @admin_bp.route("/access-control", methods=["GET"])
    @admin_required
    def get_access_control(admin):
        subject_type = request.args.get("subject_type", "")
        subject_id = request.args.get("subject_id", "")
        if subject_type not in {"user", "teacher"} or not subject_id:
            return jsonify({"message": "subject_type and subject_id are required"}), 400
        parsed_id = _object_id(subject_id)
        collection = users if subject_type == "user" else teacher_collection()
        if parsed_id is None or not collection.find_one({"_id": parsed_id}):
            return jsonify({"message": f"{subject_type.capitalize()} not found"}), 404
        override = access_overrides.find_one({
            "subject_type": subject_type,
            "subject_id": str(parsed_id),
        }) if access_overrides is not None else None
        return jsonify({
            "subject_type": subject_type,
            "subject_id": str(parsed_id),
            "permissions": override.get("permissions", {}) if override else {},
            "template": (
                override.get("template") or "Custom"
                if override
                else ""
            ),
            "updated_at": _isoformat(override.get("updated_at")) if override else None,
            "updated_by": str(override.get("updated_by", "")) if override else "",
        }), 200

    @admin_bp.route("/access-control", methods=["PUT"])
    @admin_required
    def put_access_control(admin):
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"message": "A JSON request body is required"}), 400
        subject_type = data.get("subject_type")
        subject_id = data.get("subject_id")
        permissions = data.get("permissions")
        template = data.get("template", "")
        if not isinstance(subject_type, str) or subject_type not in {"user", "teacher"} or not isinstance(subject_id, str):
            return jsonify({"message": "A valid subject_type and subject_id are required"}), 400
        if not isinstance(permissions, dict):
            return jsonify({"message": "permissions must be an object of permission toggles"}), 400
        unknown = set(permissions) - ACCESS_PERMISSION_NAMES
        if unknown or not all(isinstance(value, bool) for value in permissions.values()):
            return jsonify({"message": "Permissions must use supported names and boolean values"}), 400
        if not isinstance(template, str) or template not in {"", *ACCESS_PERMISSION_PRESETS}:
            return jsonify({"message": "template must be a supported preset name"}), 400
        parsed_id = _object_id(subject_id)
        collection = users if subject_type == "user" else teacher_collection()
        if parsed_id is None or not collection.find_one({"_id": parsed_id}):
            return jsonify({"message": f"{subject_type.capitalize()} not found"}), 404
        if access_overrides is None:
            raise RuntimeError("Access-control collection is not configured")
        now = datetime.now(timezone.utc)
        permissions = {
            **ACCESS_PERMISSION_PRESETS.get(template, {}),
            **permissions,
        }
        subject = {
            "subject_type": subject_type,
            "subject_id": str(parsed_id),
        }
        access_overrides.update_one(
            subject,
            {"$set": {
                **subject,
                "permissions": permissions,
                "template": template,
                "updated_at": now,
                "updated_by": admin["_id"],
            }},
            upsert=True,
        )
        return jsonify({
            **subject,
            "permissions": permissions,
            "template": template,
            "updated_at": now.isoformat(),
            "updated_by": str(admin["_id"]),
        }), 200

    @admin_bp.route("/admins", methods=["GET"])
    @admin_required
    def list_admins(admin):
        return jsonify([
            _admin_json(item)
            for item in admins.find({"role": "ADMIN", "is_active": True}).sort("username", 1)
        ]), 200

    @admin_bp.route("/admins", methods=["POST"])
    @admin_required
    def create_admin(admin):
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"message": "A JSON request body is required"}), 400
        username = data.get("username", "")
        password = data.get("password", "")
        if not isinstance(username, str) or not isinstance(password, str):
            return jsonify({"message": "Username and password are required"}), 400
        username = username.strip()
        if len(username) < 3 or len(username) > 80:
            return jsonify({"message": "Username must be between 3 and 80 characters"}), 400
        if len(password) < 8:
            return jsonify({"message": "Password must contain at least 8 characters"}), 400
        if admins.find_one({"username": username}):
            return jsonify({"message": "Admin username already exists"}), 409
        email = data.get("email", "")
        phone_number = data.get("phone_number", "")
        if not isinstance(email, str) or not isinstance(phone_number, str):
            return jsonify({"message": "Email and phone number must be text"}), 400
        email = email.strip().lower()
        phone_number = phone_number.strip()
        if email and (len(email) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email)):
            return jsonify({"message": "Enter a valid email address"}), 400
        if phone_number and not _valid_phone_number(phone_number):
            return jsonify({"message": "Enter a valid phone number with 7 to 15 digits"}), 400
        if email and admins.find_one({"email": email}):
            return jsonify({"message": "Admin email already exists"}), 409
        new_admin = {
            "username": username,
            "password_hash": generate_password_hash(password, method="scrypt"),
            "role": "ADMIN",
            "is_active": True,
            "created_at": datetime.now(timezone.utc),
        }
        if email:
            new_admin["email"] = email
        if phone_number:
            new_admin["phone_number"] = phone_number
        result = admins.insert_one(new_admin)
        new_admin["_id"] = result.inserted_id
        return jsonify(_admin_json(new_admin)), 201

    @admin_bp.route("/admins/<admin_id>", methods=["PATCH"])
    @admin_required
    def update_admin(admin, admin_id):
        parsed_id = _object_id(admin_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid admin ID"}), 400
        target = admins.find_one({"_id": parsed_id, "role": "ADMIN", "is_active": True})
        if not target:
            return jsonify({"message": "Admin not found"}), 404
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"message": "A JSON request body is required"}), 400
        updates = {}
        unset_fields = {}
        if "username" in data:
            username = data["username"]
            if not isinstance(username, str) or not 3 <= len(username.strip()) <= 80:
                return jsonify({"message": "Username must be between 3 and 80 characters"}), 400
            username = username.strip()
            if admins.find_one({"_id": {"$ne": parsed_id}, "username": username}):
                return jsonify({"message": "Admin username already exists"}), 409
            updates["username"] = username
        if data.get("password"):
            password = data["password"]
            if not isinstance(password, str) or len(password) < 8:
                return jsonify({"message": "Password must contain at least 8 characters"}), 400
            # Verify current password when an admin updates their own account
            if parsed_id == admin["_id"]:
                old_password = data.get("old_password", "")
                if not isinstance(old_password, str) or not old_password:
                    return jsonify({"message": "Current password is required"}), 400
                if not check_password_hash(target.get("password_hash", ""), old_password):
                    return jsonify({"message": "Current password is incorrect"}), 401
            updates["password_hash"] = generate_password_hash(password, method="scrypt")
        if "email" in data:
            email = data["email"]
            if not isinstance(email, str):
                return jsonify({"message": "Email must be text"}), 400
            email = email.strip().lower()
            if email and (len(email) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email)):
                return jsonify({"message": "Enter a valid email address"}), 400
            if email and admins.find_one({"_id": {"$ne": parsed_id}, "email": email}):
                return jsonify({"message": "Admin email already exists"}), 409
            if email:
                updates["email"] = email
            else:
                unset_fields["email"] = ""
        if "phone_number" in data:
            phone_number = data["phone_number"]
            if not isinstance(phone_number, str):
                return jsonify({"message": "Phone number must be text"}), 400
            phone_number = phone_number.strip()
            if phone_number:
                if not _valid_phone_number(phone_number):
                    return jsonify({"message": "Enter a valid phone number with 7 to 15 digits"}), 400
                updates["phone_number"] = phone_number
            else:
                unset_fields["phone_number"] = ""
        if not updates and not unset_fields:
            return jsonify({"message": "Provide a profile field or new password"}), 400
        update = {}
        if updates:
            update["$set"] = updates
        if unset_fields:
            update["$unset"] = unset_fields
        admins.update_one({"_id": parsed_id}, update)
        target.update(updates)
        for field in unset_fields:
            target.pop(field, None)
        return jsonify(_admin_json(target)), 200

    @admin_bp.route("/admins/<admin_id>", methods=["DELETE"])
    @admin_required
    def delete_admin(admin, admin_id):
        parsed_id = _object_id(admin_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid admin ID"}), 400
        if parsed_id == admin["_id"]:
            return jsonify({"message": "You cannot delete your own admin account"}), 409
        target = admins.find_one({"_id": parsed_id, "role": "ADMIN", "is_active": True})
        if not target:
            return jsonify({"message": "Admin not found"}), 404
        if admins.count_documents({"role": "ADMIN", "is_active": True}) <= 1:
            return jsonify({"message": "The last administrator cannot be deleted"}), 409
        admins.delete_one({"_id": parsed_id})
        return jsonify({"message": "Admin deleted"}), 200

    @admin_bp.route("/logout", methods=["POST"])
    @admin_required
    def admin_logout(admin):
        return jsonify({"message": "Admin logged out successfully"}), 200

    return admin_bp