
import os
from pymongo import MongoClient
from werkzeug.security import generate_password_hash
from dotenv import load_dotenv

load_dotenv()

client = MongoClient(os.getenv("MONGODB_URI"))

db = client["chatbot_db"]
admins = db["admins"]

username = "admin"
password = "Admin@12345"

existing = admins.find_one({"username": username})

if existing:
    print("Admin account already exists.")
else:
    admins.insert_one({
        "username": username,
        "password_hash": generate_password_hash(
            password,
            method="scrypt"
        ),
        "role": "ADMIN",
        "is_active": True
    })

    print("Admin account created successfully!")

client.close()
