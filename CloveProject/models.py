from flask_sqlalchemy import SQLAlchemy
from flask_login import UserMixin
from datetime import datetime, timedelta

db = SQLAlchemy()

class User(db.Model, UserMixin):
    """
    User model for storing profile information.
    """
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(80), unique=True, nullable=False)
    password = db.Column(db.String(120), nullable=False)
    
    # --- NEW: Avatar ---
    avatar = db.Column(db.String(200), nullable=True) # Stores filename
    
    # --- Roles ---
    role = db.Column(db.String(20), default='user', nullable=False)
    
    # --- Personal Info ---
    email = db.Column(db.String(120), unique=True, nullable=True)
    phone_number = db.Column(db.String(20), nullable=True)
    date_of_birth = db.Column(db.Date, nullable=True)
    gender = db.Column(db.String(10), nullable=True) 

    # --- Body Stats & Goals ---
    height_cm = db.Column(db.Float, default=170.0)
    weight_kg = db.Column(db.Float, default=70.0)
    last_weight_update = db.Column(db.DateTime, default=datetime.utcnow)
    target_calories = db.Column(db.Float, default=2000.0)
    weight_goal = db.Column(db.Float, nullable=True) 

    # --- Quick Stats ---
    target_water_ml = db.Column(db.Float, default=2000.0)
    current_water_ml = db.Column(db.Float, default=0.0)
    target_sleep_hours = db.Column(db.Float, default=8.0)
    current_sleep_hours = db.Column(db.Float, default=0.0)
    target_workout_minutes = db.Column(db.Float, default=45.0)
    current_workout_minutes = db.Column(db.Float, default=0.0)

    # --- Preferences & Restrictions ---
    goals = db.Column(db.Text, default="Eat healthier") 
    diet_plan = db.Column(db.Text, nullable=True)
    favorite_foods = db.Column(db.Text, nullable=True)
    allergies = db.Column(db.Text, nullable=True)
    food_avoidances = db.Column(db.Text, nullable=True)
    
    # --- Settings ---
    notifications_enabled = db.Column(db.Boolean, default=True)
    dark_mode_enabled = db.Column(db.Boolean, default=True)

    # --- AI Context ---
    last_suggestion = db.Column(db.Text, nullable=True) 
    
    # --- Relationships ---
    meal_logs = db.relationship('MealLog', backref='user', lazy=True)
    chat_history = db.relationship('ChatHistory', backref='user', lazy=True)
    body_fat_logs = db.relationship('BodyFatLog', backref='user', lazy=True)

    def calculate_bmi(self):
        if self.height_cm > 0:
            height_m = self.height_cm / 100
            bmi = self.weight_kg / (height_m * height_m)
            return round(bmi, 2)
        return 0

    def needs_weight_update(self):
        ninety_days_ago = datetime.utcnow() - timedelta(days=90)
        return self.last_weight_update < ninety_days_ago
    
    def get_role_display(self):
        if self.role == 'admin': return 'Admin'
        if self.role == 'pt': return 'PT'
        return 'Học viên'

    # Helper to get avatar URL
    def get_avatar_url(self):
        if self.avatar:
            return f"/static/profile_pics/{self.avatar}"
        return "https://via.placeholder.com/100" # Default placeholder

class MealLog(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    food_eaten = db.Column(db.Text, nullable=False)
    calories = db.Column(db.Float, default=0)
    protein = db.Column(db.Float, default=0)
    carbs = db.Column(db.Float, default=0)
    fat = db.Column(db.Float, default=0)
    analysis = db.Column(db.Text)
    meal_time = db.Column(db.String(10), default='noon')
    timestamp = db.Column(db.DateTime, default=datetime.utcnow)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)

class ChatHistory(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    role = db.Column(db.String(10), nullable=False)
    message = db.Column(db.Text, nullable=False)
    timestamp = db.Column(db.DateTime, default=datetime.utcnow, index=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)

class BodyFatLog(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    timestamp = db.Column(db.DateTime, default=datetime.utcnow, index=True)
    percentage = db.Column(db.Float, nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)