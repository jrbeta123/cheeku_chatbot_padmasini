
from datetime import datetime, timedelta, timezone
from functools import wraps

import jwt

from flask import Blueprint, request, jsonify
from werkzeug.security import check_password_hash


def create_admin_blueprint(admins, jwt_secret):

    admin_bp = Blueprint(
        "admin",
        __name__,
        url_prefix="/api/admin"
    )

    ADMIN_TOKEN_EXPIRY_HOURS = 8

    # -----------------------------------------
    # ADMIN TOKEN VERIFICATION
    # -----------------------------------------

    def admin_required(f):

        @wraps(f)
        def decorated(*args, **kwargs):

            auth_header = request.headers.get(
                "Authorization", ""
            )

            if not auth_header.startswith("Bearer "):
                return jsonify({
                    "message": "Admin token required"
                }), 401

            token = auth_header.split(" ", 1)[1]

            try:
                payload = jwt.decode(
                    token,
                    jwt_secret,
                    algorithms=["HS256"],
                    options={
                        "require": ["exp", "iat", "sub", "role", "type"]
                    }
                )

                if (
                    payload.get("role") != "ADMIN"
                    or payload.get("type") != "admin"
                ):
                    return jsonify({
                        "message": "Admin access denied"
                    }), 403

                admin = admins.find_one({
                    "_id": __import__("bson").ObjectId(
                        payload["sub"]
                    ),
                    "role": "ADMIN",
                    "is_active": True
                })

                if not admin:
                    return jsonify({
                        "message": "Admin account unavailable"
                    }), 403

            except jwt.ExpiredSignatureError:
                return jsonify({
                    "message": "Admin token expired"
                }), 401

            except (jwt.InvalidTokenError, ValueError, TypeError):
                return jsonify({
                    "message": "Invalid admin token"
                }), 401

            return f(admin, *args, **kwargs)

        return decorated

    # -----------------------------------------
    # ADMIN LOGIN
    # -----------------------------------------

    @admin_bp.route("/login", methods=["POST"])
    def admin_login():

        data = request.get_json(silent=True) or {}

        username = data.get("username", "").strip()
        password = data.get("password", "")

        if not username or not password:
            return jsonify({
                "message": "Username and password are required"
            }), 400

        admin = admins.find_one({
            "username": username,
            "role": "ADMIN",
            "is_active": True
        })

        if not admin or not check_password_hash(
            admin["password_hash"],
            password
        ):
            return jsonify({
                "message": "Invalid admin credentials"
            }), 401

        now = datetime.now(timezone.utc)

        payload = {
            "sub": str(admin["_id"]),
            "username": admin["username"],
            "role": "ADMIN",
            "type": "admin",
            "iat": now,
            "exp": now + timedelta(
                hours=ADMIN_TOKEN_EXPIRY_HOURS
            )
        }

        token = jwt.encode(
            payload,
            jwt_secret,
            algorithm="HS256"
        )

        return jsonify({
            "message": "Admin login successful",
            "token": token,
            "admin": {
                "username": admin["username"],
                "role": "ADMIN"
            }
        }), 200

    # -----------------------------------------
    # VERIFY ADMIN
    # -----------------------------------------

    @admin_bp.route("/me", methods=["GET"])
    @admin_required
    def admin_me(admin):

        return jsonify({
            "authenticated": True,
            "admin": {
                "username": admin["username"],
                "role": "ADMIN"
            }
        }), 200

    # -----------------------------------------
    # ADMIN DASHBOARD
    # -----------------------------------------

    @admin_bp.route("/dashboard", methods=["GET"])
    @admin_required
    def admin_dashboard(admin):

        return jsonify({
            "message": "Welcome to Admin Dashboard",
            "username": admin["username"],
            "statistics": {
                "total_users": 0,
                "active_users": 0,
                "total_chats": 0
            }
        }), 200

    # -----------------------------------------
    # ADMIN LOGOUT
    # -----------------------------------------

    @admin_bp.route("/logout", methods=["POST"])
    @admin_required
    def admin_logout(admin):

        # JWT is stateless. The frontend must discard
        # its token. The token expires after 8 hours.

        return jsonify({
            "message": "Admin logged out successfully"
        }), 200

    return admin_bp
