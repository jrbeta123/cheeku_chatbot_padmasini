import logging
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


def _isoformat(value):
    if isinstance(value, datetime):
        return value.isoformat()
    return value


def _object_id(value):
    if not ObjectId.is_valid(value):
        return None
    return ObjectId(value)


def _admin_json(admin):
    return {
        "id": str(admin["_id"]),
        "username": admin["username"],
        "role": admin.get("role", "ADMIN"),
        "created_at": _isoformat(admin.get("created_at")),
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


def _material_json(material, subjects):
    subject = subjects.find_one({"_id": material.get("subject_id")})
    return {
        "id": str(material["_id"]),
        "title": material.get("title", ""),
        "type": material.get("type", ""),
        "subject_id": str(material.get("subject_id", "")),
        "subject_name": subject.get("name", "") if subject else "",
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
    subjects,
    materials,
    chats,
    upload_directory,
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
        for subject in subjects.find().sort("created_at", -1).limit(5):
            activity.append({
                "type": "subject",
                "description": f"Subject added: {subject.get('name', 'Untitled')}",
                "created_at": _isoformat(subject.get("created_at")),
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
                "total_subjects": subjects.count_documents({}),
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
        return jsonify({"message": "User deleted"}), 200

    @admin_bp.route("/subjects", methods=["GET"])
    @admin_required
    def list_subjects(admin):
        result = []
        for subject in subjects.find().sort("name", 1):
            item = {
                "id": str(subject["_id"]),
                "name": subject.get("name", ""),
                "description": subject.get("description", ""),
                "created_at": _isoformat(subject.get("created_at")),
                "material_count": materials.count_documents({
                    "subject_id": subject["_id"],
                }),
            }
            result.append(item)
        return jsonify(result), 200

    @admin_bp.route("/subjects", methods=["POST"])
    @admin_required
    def create_subject(admin):
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"message": "A JSON request body is required"}), 400
        name = data.get("name", "")
        description = data.get("description", "")
        if not isinstance(name, str) or not isinstance(description, str):
            return jsonify({"message": "Subject name and description must be text"}), 400
        name = name.strip()
        if not name or len(name) > 100:
            return jsonify({"message": "Subject name must be between 1 and 100 characters"}), 400
        if subjects.find_one({"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}}):
            return jsonify({"message": "A subject with that name already exists"}), 409

        subject = {
            "name": name,
            "description": description.strip(),
            "created_at": datetime.now(timezone.utc),
        }
        result = subjects.insert_one(subject)
        subject["_id"] = result.inserted_id
        return jsonify({
            "id": str(subject["_id"]),
            "name": subject["name"],
            "description": subject["description"],
            "created_at": _isoformat(subject["created_at"]),
            "material_count": 0,
        }), 201

    @admin_bp.route("/subjects/<subject_id>", methods=["PATCH"])
    @admin_required
    def update_subject(admin, subject_id):
        parsed_id = _object_id(subject_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid subject ID"}), 400
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"message": "A JSON request body is required"}), 400
        subject = subjects.find_one({"_id": parsed_id})
        if not subject:
            return jsonify({"message": "Subject not found"}), 404

        updates = {}
        if "name" in data:
            name = data["name"]
            if not isinstance(name, str) or not name.strip() or len(name.strip()) > 100:
                return jsonify({"message": "Subject name must be between 1 and 100 characters"}), 400
            name = name.strip()
            duplicate = subjects.find_one({
                "_id": {"$ne": parsed_id},
                "name": {"$regex": f"^{re.escape(name)}$", "$options": "i"},
            })
            if duplicate:
                return jsonify({"message": "A subject with that name already exists"}), 409
            updates["name"] = name
        if "description" in data:
            if not isinstance(data["description"], str):
                return jsonify({"message": "Description must be text"}), 400
            updates["description"] = data["description"].strip()
        if updates:
            subjects.update_one({"_id": parsed_id}, {"$set": updates})
        subject.update(updates)
        return jsonify({
            "id": str(subject["_id"]),
            "name": subject.get("name", ""),
            "description": subject.get("description", ""),
            "created_at": _isoformat(subject.get("created_at")),
            "material_count": materials.count_documents({"subject_id": parsed_id}),
        }), 200

    @admin_bp.route("/subjects/<subject_id>", methods=["DELETE"])
    @admin_required
    def delete_subject(admin, subject_id):
        parsed_id = _object_id(subject_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid subject ID"}), 400
        if materials.count_documents({"subject_id": parsed_id}):
            return jsonify({
                "message": "Move or delete this subject's learning materials first",
            }), 409
        result = subjects.delete_one({"_id": parsed_id})
        if not result.deleted_count:
            return jsonify({"message": "Subject not found"}), 404
        return jsonify({"message": "Subject deleted"}), 200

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
        subject_id = payload.get(
            "subject_id",
            str(existing.get("subject_id", "")) if existing else "",
        )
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

        if not all(isinstance(value, str) for value in (title, kind, subject_id, chapter, description, content)):
            return None, "Material fields must be text"
        title = title.strip()
        kind = kind.strip().lower()
        chapter = chapter.strip()
        parsed_subject_id = _object_id(subject_id)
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
        if parsed_subject_id is not None and not subjects.find_one({"_id": parsed_subject_id}):
            return None, "Select a valid subject"
        if len(description) > 2000:
            return None, "Description cannot exceed 2000 characters"
        if kind in {"text", "rich_text"} and not content.strip():
            return None, "Text or rich text materials require content"

        changes = {
            "title": title,
            "type": kind,
            "subject_id": parsed_subject_id,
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
        subject_id = request.args.get("subject_id")
        if subject_id:
            parsed_id = _object_id(subject_id)
            if parsed_id is None:
                return jsonify({"message": "Invalid subject ID"}), 400
            query["subject_id"] = parsed_id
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
            _material_json(item, subjects)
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
        return jsonify(_material_json(changes, subjects)), 201

    @admin_bp.route("/materials/<material_id>", methods=["GET"])
    @admin_required
    def get_material(admin, material_id):
        parsed_id = _object_id(material_id)
        if parsed_id is None:
            return jsonify({"message": "Invalid material ID"}), 400
        material = materials.find_one({"_id": parsed_id})
        if not material:
            return jsonify({"message": "Learning material not found"}), 404
        return jsonify(_material_json(material, subjects)), 200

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
        return jsonify(_material_json(material, subjects)), 200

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
        return jsonify(_material_json(material, subjects)), 200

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
        new_admin = {
            "username": username,
            "password_hash": generate_password_hash(password, method="scrypt"),
            "role": "ADMIN",
            "is_active": True,
            "created_at": datetime.now(timezone.utc),
        }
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
        if not updates:
            return jsonify({"message": "Provide a username or new password"}), 400
        admins.update_one({"_id": parsed_id}, {"$set": updates})
        target.update(updates)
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