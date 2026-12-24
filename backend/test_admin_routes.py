import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import jwt
from bson import ObjectId
from flask import Flask

from admin_routes import create_admin_blueprint


class AdminRouteTests(unittest.TestCase):
    def setUp(self):
        self.secret = "0123456789abcdef0123456789abcdef"
        self.admin_id = ObjectId()
        self.user_id = ObjectId()
        self.teacher_id = ObjectId()
        self.admin = {
            "_id": self.admin_id,
            "username": "root",
            "role": "ADMIN",
            "is_active": True,
            "password_hash": "hash",
        }
        self.admins = MagicMock()

        def find_admin(query):
            if query.get("_id") == {"$ne": self.admin_id}:
                return None
            return self.admin

        self.admins.find_one.side_effect = find_admin
        self.users = MagicMock()
        self.users.find_one.return_value = {"_id": self.user_id}
        self.teachers = MagicMock()
        self.teachers.find_one.return_value = {"_id": self.teacher_id}
        self.teachers.insert_one.return_value = MagicMock(inserted_id=self.teacher_id)
        self.overrides = MagicMock()
        self.saved_override = None

        def find_override(query):
            if (
                self.saved_override
                and self.saved_override["subject_type"] == query["subject_type"]
                and self.saved_override["subject_id"] == query["subject_id"]
            ):
                return self.saved_override
            return None

        def update_override(query, update, upsert=False):
            self.saved_override = update["$set"]

        self.overrides.find_one.side_effect = find_override
        self.overrides.update_one.side_effect = update_override
        app = Flask(__name__)
        app.register_blueprint(create_admin_blueprint(
            admins=self.admins,
            jwt_secret=self.secret,
            users=self.users,
            materials=MagicMock(),
            chats=MagicMock(),
            upload_directory="uploads",
            teachers=self.teachers,
            access_overrides=self.overrides,
        ))
        self.client = app.test_client()
        now = datetime.now(timezone.utc)
        self.headers = {
            "Authorization": "Bearer " + jwt.encode({
                "sub": str(self.admin_id),
                "role": "ADMIN",
                "type": "admin",
                "iat": now,
                "exp": now + timedelta(minutes=5),
            }, self.secret, algorithm="HS256")
        }

    def test_teacher_profile_requires_valid_cefr_level(self):
        profile = {
            "full_name": "Ada Example",
            "email": "ada@example.test",
            "languages_taught": [{"language": "Spanish", "proficiency": "C1"}],
            "status": "active",
        }
        created = self.client.post("/api/admin/teachers", json=profile, headers=self.headers)
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.json["handle"], "ada-example")

        invalid = self.client.post(
            "/api/admin/teachers",
            json={**profile, "languages_taught": [{"language": "Spanish", "proficiency": "D1"}]},
            headers=self.headers,
        )
        self.assertEqual(invalid.status_code, 400)

    def test_access_control_persists_overrides_and_audit_fields(self):
        permissions = {"chat.use": False, "teachers.view": True}
        response = self.client.put("/api/admin/access-control", json={
            "subject_type": "user",
            "subject_id": str(self.user_id),
            "permissions": permissions,
            "template": "Read-Only Learner",
        }, headers=self.headers)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["updated_by"], str(self.admin_id))
        self.assertEqual(self.saved_override["permissions"]["materials.view"], True)

        loaded = self.client.get(
            f"/api/admin/access-control?subject_type=user&subject_id={self.user_id}",
            headers=self.headers,
        )
        self.assertEqual(loaded.status_code, 200)
        self.assertFalse(loaded.json["permissions"]["chat.use"])

    def test_admin_contact_fields_are_returned_without_password_hash(self):
        response = self.client.patch(
            f"/api/admin/admins/{self.admin_id}",
            json={"email": "admin@example.test", "phone_number": "+1 (555) 123-4567"},
            headers=self.headers,
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["email"], "admin@example.test")
        self.assertEqual(response.json["phone_number"], "+1 (555) 123-4567")
        self.assertNotIn("password_hash", response.json)

        invalid = self.client.patch(
            f"/api/admin/admins/{self.admin_id}",
            json={"phone_number": "abc"},
            headers=self.headers,
        )
        self.assertEqual(invalid.status_code, 400)


if __name__ == "__main__":
    unittest.main()
