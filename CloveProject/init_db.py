from flask import Flask
from models import db, User, MealLog, ChatHistory
from app import app  # Import the app to get the config

with app.app_context():
    print("Dropping all tables (if they exist)...")
    db.drop_all()  # Use drop_all() to be safe
    print("Creating all database tables...")
    db.create_all()
    print("Database 'clove.db' created successfully with all tables!")

