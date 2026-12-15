
import os
import secrets
from datetime import datetime, timedelta, timezone
from functools import wraps

import jwt
from bson import ObjectId
from dotenv import load_dotenv
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from pymongo import MongoClient
from werkzeug.security import (
    check_password_hash,
    generate_password_hash,
)

from admin_routes import create_admin_blueprint

load_dotenv()

app = Flask(__name__)

# --------------------------------------------------
# CORS CONFIGURATION
# --------------------------------------------------

FRONTEND_URL = os.getenv("FRONTEND_URL")

CORS(
    app,
    resources={
        r"/*": {
            "origins": [FRONTEND_URL]
        }
    },
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

# --------------------------------------------------
# CONFIGURATION
# --------------------------------------------------

JWT_SECRET = os.getenv("JWT_SECRET", "change-this-secret")
JWT_EXPIRY_HOURS = 24

MONGODB_URI = os.getenv("MONGODB_URI")

if not MONGODB_URI:
    raise RuntimeError("MONGODB_URI is missing")

mongo_client = MongoClient(MONGODB_URI)

db = mongo_client["chatbot_db"]

users = db["users"]
chat_collection = db["chat_history"]
reset_tokens = db["password_reset_tokens"]
admins = db["admins"]
subjects = db["subjects"]
learning_materials = db["learning_materials"]

app.config["MAX_CONTENT_LENGTH"] = 100 * 1024 * 1024

for subject_name in ("Physics", "Chemistry", "Mathematics", "Biology"):
    subjects.update_one(
        {"name": subject_name},
        {
            "$setOnInsert": {
                "name": subject_name,
                "description": "",
                "created_at": datetime.now(timezone.utc),
            }
        },
        upsert=True,
    )

bootstrap_username = os.getenv("ADMIN_USERNAME", "").strip()
bootstrap_password = os.getenv("ADMIN_PASSWORD", "")
if bootstrap_username and bootstrap_password and admins.count_documents({}) == 0:
    admins.insert_one({
        "username": bootstrap_username,
        "password_hash": generate_password_hash(
            bootstrap_password,
            method="scrypt",
        ),
        "role": "ADMIN",
        "is_active": True,
        "created_at": datetime.now(timezone.utc),
    })

app.register_blueprint(create_admin_blueprint(
    admins=admins,
    jwt_secret=JWT_SECRET,
    users=users,
    subjects=subjects,
    materials=learning_materials,
    chats=chat_collection,
    upload_directory=os.getenv(
        "ADMIN_UPLOAD_DIR",
        os.path.join(os.path.dirname(__file__), "uploads"),
    ),
))


def published_course_json(material):
    return {
        "id": str(material["_id"]),
        "title": material.get("title", ""),
        "description": material.get("description", ""),
        "language": material.get("language", "Hindi"),
        "main_category": material.get("main_category", ""),
        "subcategory": material.get("subcategory", ""),
        "topic": material.get("topic", ""),
        "chapter": material.get("chapter", ""),
        "difficulty": material.get("difficulty", "Beginner"),
        "display_order": material.get("display_order", 0),
        "type": material.get("type", ""),
        "content": material.get("content", ""),
        "learning_objectives": material.get("learning_objectives", ""),
        "tags": material.get("tags", []),
        "reference_material": material.get("reference_material", ""),
        "status": "published",
        "content_items": material.get("content_items", []),
        "file_name": material.get("file_name", ""),
        "file_size": material.get("file_size"),
        "content_type": material.get("content_type", ""),
        "file_url": (
            f"/api/materials/{material['_id']}/file"
            if material.get("storage_key") else ""
        ),
        "created_at": material.get("created_at").isoformat() if isinstance(material.get("created_at"), datetime) else material.get("created_at"),
        "updated_at": material.get("updated_at").isoformat() if isinstance(material.get("updated_at"), datetime) else material.get("updated_at"),
    }


@app.errorhandler(413)
def request_entity_too_large(error):
    return jsonify({"message": "Uploaded file exceeds the 100 MB limit"}), 413

# --------------------------------------------------
# JWT TOKEN
# --------------------------------------------------

def create_token(login_id):
    payload = {
        "login_id": login_id,
        "exp": datetime.now(timezone.utc)
        + timedelta(hours=JWT_EXPIRY_HOURS)
    }

    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def token_required(f):

    @wraps(f)
    def decorated(*args, **kwargs):

        auth_header = request.headers.get("Authorization", "")

        if not auth_header.startswith("Bearer "):
            return jsonify({"message": "Missing token"}), 401

        token = auth_header.split(" ", 1)[1]

        try:
            payload = jwt.decode(
                token,
                JWT_SECRET,
                algorithms=["HS256"]
            )

        except jwt.ExpiredSignatureError:
            return jsonify({"message": "Token expired"}), 401

        except jwt.InvalidTokenError:
            return jsonify({"message": "Invalid token"}), 401

        return f(payload["login_id"], *args, **kwargs)

    return decorated


# --------------------------------------------------
# REGISTER
# --------------------------------------------------

@app.route("/api/register", methods=["POST"])
@app.route("/register", methods=["POST"])
def register():

    data = request.get_json(silent=True) or {}

    login_id = data.get("login_id", "").strip()
    email = data.get("email", "").strip().lower()
    password = data.get("password", "")

    if not login_id or not email or not password:
        return jsonify({
            "message": "All fields are required"
        }), 400

    if len(password) < 8:
        return jsonify({
            "message": "Password must contain at least 8 characters"
        }), 400

    if users.find_one({"login_id": login_id}):
        return jsonify({
            "message": "Login ID already exists"
        }), 400

    if users.find_one({"email": email}):
        return jsonify({
            "message": "Email already registered"
        }), 400

    users.insert_one({
        "login_id": login_id,
        "email": email,
        "password": generate_password_hash(password),
        "created_at": datetime.now(timezone.utc),
    })

    return jsonify({
        "message": "Registration successful"
    }), 201


# --------------------------------------------------
# LOGIN
# --------------------------------------------------

@app.route("/api/login", methods=["POST"])
@app.route("/login", methods=["POST"])
def login():

    data = request.get_json(silent=True) or {}

    login_id = data.get("login_id", "").strip()
    password = data.get("password", "")

    user = users.find_one({
        "login_id": login_id
    })

    if user and check_password_hash(user["password"], password):

        return jsonify({
            "message": "Login successful",
            "token": create_token(login_id),
            "login_id": login_id
        })

    return jsonify({
        "message": "Invalid ID or Password"
    }), 401


# --------------------------------------------------
# FORGOT PASSWORD
# --------------------------------------------------

@app.route("/api/forgot-password", methods=["POST"])
@app.route("/forgot-password", methods=["POST"])
def forgot_password():

    data = request.get_json(silent=True) or {}

    login_id = data.get("login_id", "").strip()

    user = users.find_one({
        "login_id": login_id
    })

    if not user:
        return jsonify({
            "message": "If the account exists, reset instructions will be sent."
        })

    # Generate a random, temporary reset token
    token = secrets.token_urlsafe(32)

    reset_tokens.insert_one({
        "login_id": login_id,
        "token": token,
        "expires_at": datetime.now(timezone.utc)
        + timedelta(minutes=15)
    })

    frontend_url = FRONTEND_URL

    reset_link = f"{frontend_url}/?token={token}"

    # Temporary development approach:
    # Check Render logs to retrieve the reset link.
    print("PASSWORD RESET LINK:", reset_link)

    return jsonify({
        "message": "Reset link generated. Check backend logs for the link."
    })


# --------------------------------------------------
# RESET PASSWORD
# --------------------------------------------------

@app.route("/api/reset-password", methods=["POST"])
@app.route("/reset-password", methods=["POST"])
def reset_password():

    data = request.get_json(silent=True) or {}

    token = data.get("token", "")
    new_password = data.get("new_password", "")

    if not token or not new_password:
        return jsonify({
            "message": "Token and new password are required"
        }), 400

    if len(new_password) < 8:
        return jsonify({
            "message": "Password must contain at least 8 characters"
        }), 400

    reset_record = reset_tokens.find_one({
        "token": token
    })

    if not reset_record:
        return jsonify({
            "message": "Invalid reset token"
        }), 400

    expires_at = reset_record["expires_at"]

    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if datetime.now(timezone.utc) > expires_at:
        reset_tokens.delete_one({"_id": reset_record["_id"]})

        return jsonify({
            "message": "Reset link expired"
        }), 400

    users.update_one(
        {"login_id": reset_record["login_id"]},
        {
            "$set": {
                "password": generate_password_hash(new_password)
            }
        }
    )

    # Token can only be used once
    reset_tokens.delete_one({
        "_id": reset_record["_id"]
    })

    return jsonify({
        "message": "Password updated successfully"
    })


# --------------------------------------------------
# CHATBOT FUNCTION
# --------------------------------------------------

def chat_with_gpt(prompt):

    # Connect your existing OpenAI implementation here.
    # This placeholder prevents a missing client from crashing the app.

    raise RuntimeError("OpenAI chatbot integration is not configured")


# --------------------------------------------------
# CHAT API
# --------------------------------------------------

@app.route("/api/chat", methods=["POST"])
@app.route("/chat", methods=["POST"])
@token_required
def chat(login_id):

    data = request.get_json(silent=True) or {}

    user_message = data.get("message", "").strip()

    if not user_message:
        return jsonify({
            "message": "Message is required"
        }), 400

    try:
        ai_response = chat_with_gpt(user_message)

    except Exception as e:
        return jsonify({
            "message": f"AI error: {str(e)}"
        }), 500

    chat_collection.insert_one({
        "login_id": login_id,
        "user_message": user_message,
        "ai_response": ai_response,
        "timestamp": datetime.now(timezone.utc)
    })

    return jsonify({
        "reply": ai_response
    })


# --------------------------------------------------
# CHAT HISTORY
# --------------------------------------------------

@app.route("/api/history", methods=["GET"])
@app.route("/history", methods=["GET"])
@token_required
def get_history(login_id):

    chats = list(
        chat_collection.find(
            {"login_id": login_id},
            {"_id": 0, "login_id": 0}
        ).sort("timestamp", -1)
    )

    for chat_item in chats:
        if isinstance(chat_item.get("timestamp"), datetime):
            chat_item["timestamp"] = chat_item["timestamp"].isoformat()

    return jsonify(chats)


# --------------------------------------------------
# PUBLISHED COURSE MATERIALS
# --------------------------------------------------

@app.route("/api/materials", methods=["GET"])
@token_required
def list_published_materials(login_id):
    if not users.find_one({"login_id": login_id}):
        return jsonify({"message": "User account unavailable"}), 403

    query = {"status": "published"}
    language = request.args.get("language", "").strip()
    main_category = request.args.get("category", "").strip()
    subcategory = request.args.get("subcategory", "").strip()
    search = request.args.get("search", "").strip()
    if language:
        query["language"] = language
    if main_category:
        query["main_category"] = main_category
    if subcategory:
        query["subcategory"] = subcategory
    if search:
        import re
        pattern = re.escape(search)
        query["$or"] = [
            {"title": {"$regex": pattern, "$options": "i"}},
            {"topic": {"$regex": pattern, "$options": "i"}},
            {"description": {"$regex": pattern, "$options": "i"}},
        ]

    result = [
        published_course_json(material)
        for material in learning_materials.find(query).sort([
            ("display_order", 1),
            ("created_at", -1),
        ])
    ]
    return jsonify(result), 200


@app.route("/api/materials/<material_id>", methods=["GET"])
@token_required
def get_published_material(login_id, material_id):
    if not users.find_one({"login_id": login_id}):
        return jsonify({"message": "User account unavailable"}), 403
    if not ObjectId.is_valid(material_id):
        return jsonify({"message": "Invalid material ID"}), 400
    material = learning_materials.find_one({
        "_id": ObjectId(material_id),
        "status": "published",
    })
    if not material:
        return jsonify({"message": "Published learning material not found"}), 404
    return jsonify(published_course_json(material)), 200


@app.route("/api/materials/<material_id>/file", methods=["GET"])
@token_required
def get_published_material_file(login_id, material_id):
    if not users.find_one({"login_id": login_id}):
        return jsonify({"message": "User account unavailable"}), 403
    if not ObjectId.is_valid(material_id):
        return jsonify({"message": "Invalid material ID"}), 400
    material = learning_materials.find_one({
        "_id": ObjectId(material_id),
        "status": "published",
    })
    if not material or not material.get("storage_key"):
        return jsonify({"message": "Published material file not found"}), 404
    upload_directory = os.getenv(
        "ADMIN_UPLOAD_DIR",
        os.path.join(os.path.dirname(__file__), "uploads"),
    )
    return send_from_directory(
        upload_directory,
        material["storage_key"],
        as_attachment=False,
        download_name=material.get("file_name") or material["storage_key"],
    )


# --------------------------------------------------
# HEALTH CHECK
# --------------------------------------------------

@app.route("/health", methods=["GET"])
def health():

    return jsonify({
        "status": "ok",
        "message": "Flask backend is running"
    })


# --------------------------------------------------
# RUN SERVER
# --------------------------------------------------

if __name__ == "__main__":

    app.run(
        host="0.0.0.0",
        port=int(os.getenv("PORT", 5000)),
        debug=False
    )
