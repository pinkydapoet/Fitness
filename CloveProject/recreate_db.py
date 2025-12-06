import os
from app import app, db
from models import User, MealLog, ChatHistory

# Create an application context
with app.app_context():
    # Drop all tables
    db.drop_all()
    
    # Create all tables with new schema
    db.create_all()
    
    print("Database tables recreated successfully!")