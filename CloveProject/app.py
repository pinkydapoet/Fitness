import os
import google.generativeai as genai
import PIL.Image
import markdown
import base64 
import io 
import json 
from utils import process_image
from functools import wraps 
from datetime import datetime, time, timedelta
from werkzeug.utils import secure_filename 
from dotenv import load_dotenv
from flask import Flask, render_template, request, redirect, url_for, flash, jsonify
from flask_sqlalchemy import SQLAlchemy
from flask_login import LoginManager, login_user, logout_user, login_required, current_user
from flask_bcrypt import Bcrypt
from models import db, User, MealLog, ChatHistory, BodyFatLog
from sqlalchemy import func, case

# --- App Initialization ---
load_dotenv() 

app = Flask(__name__)
app.config['SECRET_KEY'] = '3edd190a62cd6e11d6b37933d8932016b8b6ebd9b9b9f104984b0b8627dea531'
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///clove.db'
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
# Upload folder config
app.config['UPLOAD_FOLDER'] = 'static/profile_pics'
ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'gif'}

db.init_app(app)
bcrypt = Bcrypt(app)
login_manager = LoginManager(app)
login_manager.login_view = 'login'
login_manager.login_message_category = 'info'

UPLOAD_FOLDER = 'static/uploads/meals'
app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

with app.app_context():
    db.create_all()
    # Ensure upload directory exists
    os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

# --- Configure Gemini API ---
try:
    genai.configure(api_key=os.environ["GEMINI_API_KEY"])
    gemini_model = genai.GenerativeModel('gemini-2.5-flash')
except Exception as e:
    print(f"Error configuring Gemini: {e}")
    gemini_model = None

# --- User Session Management ---
@login_manager.user_loader
def load_user(user_id):
    return User.query.get(int(user_id))

def api_login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if not current_user.is_authenticated:
            return jsonify({'error': 'Authentication required. Please log in again.'}), 401
        return f(*args, **kwargs)
    return decorated_function

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

# --- Helper Functions ---

def get_dashboard_data(user_id):
    """Helper to fetch dashboard stats (Calories only)."""
    today_start = datetime.combine(datetime.utcnow().date(), time.min)
    today_end = datetime.combine(datetime.utcnow().date(), time.max)

    # Calorie Distribution
    calorie_data = db.session.query(
        MealLog.meal_time,
        func.sum(MealLog.calories)
    ).filter(
        MealLog.user_id == user_id,
        MealLog.timestamp >= today_start,
        MealLog.timestamp <= today_end
    ).group_by(MealLog.meal_time).all()

    calorie_dist = {"morning": 0, "noon": 0, "evening": 0}
    for meal_time, total_calories in calorie_data:
        if meal_time in calorie_dist and total_calories is not None:
            calorie_dist[meal_time] = float(total_calories)
    
    total_calories_today = sum(calorie_dist.values())
    
    return {
        "calorie_distribution": calorie_dist,
        "total_calories_today": total_calories_today
    }

def get_recent_meal_logs(user_id, limit=3):
    """Retrieves recent meal logs for RAG."""
    try:
        logs = MealLog.query.filter_by(user_id=user_id)\
                     .order_by(MealLog.timestamp.desc())\
                     .limit(limit)\
                     .all()
        if not logs:
            return "No recent meal data."
        history_list = []
        for log in logs:
            log_date = log.timestamp.strftime('%Y-%m-%d')
            history_list.append(
                f"- On {log_date}: Ate {log.food_eaten} "
                f"({log.calories} kcal, {log.protein}g protein, {log.carbs}g carbs, {log.fat}g fat)"
            )
        return "\n".join(history_list)
    except Exception as e:
        print(f"Error retrieving meal logs: {e}")
        return "Could not retrieve meal data."

def get_recent_body_fat_logs(user_id, limit=3):
    """Retrieves recent body fat logs for RAG."""
    try:
        logs = BodyFatLog.query.filter_by(user_id=user_id)\
                         .order_by(BodyFatLog.timestamp.desc())\
                         .limit(limit)\
                         .all()
        if not logs:
            return "No body fat data logged."
        log_list = [f"{log.timestamp.strftime('%Y-%m-%d')}: {log.percentage}%" for log in logs]
        latest_log = logs[0]
        trend = "stable"
        if len(logs) > 1:
            if logs[0].percentage < logs[-1].percentage:
                trend = "decreasing"
            elif logs[0].percentage > logs[-1].percentage:
                trend = "increasing"
        return (f"Latest reading: {latest_log.percentage}% on {latest_log.timestamp.strftime('%Y-%m-%d')}. "
                f"Recent trend is {trend}.")
    except Exception as e:
        print(f"Error retrieving body fat logs: {e}")
        return "Could not retrieve body fat data."

# --- RAG Helper for Meal Suggestion LIST ---
def generate_suggestion(user, total_calories_today):
    if not gemini_model:
        return [] 

    try:
        # --- RAG STEP 1: RETRIEVE ---
        bmi = user.calculate_bmi()
        recent_meals_context = get_recent_meal_logs(user.id)
        body_fat_context = get_recent_body_fat_logs(user.id)
        target_calories = user.target_calories or 2000.0 
        remaining_calories = target_calories - total_calories_today

        if remaining_calories <= 300:
             return [{"name": "Bạn đã gần đạt mục tiêu calo!", "calories": 0, "tags": ["Làm tốt lắm"], "image_query": "healthy snack"}]

        # --- RAG STEP 2: AUGMENT ---
        prompt = f"""
        You are "Clove," a helpful student diet assistant.
        Your goal is to suggest 2-3 specific meal items for the user based on their data.

        **USER PROFILE:**
        - Health Goal: "{user.goals}"
        - BMI: {bmi}
        - Allergies: "{user.allergies}"
        - Body Fat Data: "{body_fat_context}"
        - Avoids: "{user.food_avoidances}"
        - Favorites: "{user.favorite_foods}"

        **TODAY'S STATUS:**
        - Calories Eaten: {total_calories_today} kcal
        - Daily Target: {target_calories} kcal
        - Calories Remaining: {remaining_calories} kcal

        **RECENT MEAL HISTORY (Retrieved):**
        {recent_meals_context}

        **TASK:**
        Based on ALL data, suggest 2 or 3 specific meals (like "Salad Ức Gà Quinoa" or "Cơm Gạo Lứt + Cá Hồi").
        For each meal, provide estimated calories and 1-2 relevant tags (e.g., "Ít carb", "Nhiều protein", "Không gluten").
        
        **RETURN FORMAT:**
        Return ONLY a valid JSON array of objects. Do not add any other text or markdown.
        Example:
        [
          {{"name": "Salad Ức Gà Quinoa", "calories": 450, "tags": ["Nhiều protein", "Không gluten"], "image_query": "chicken quinoa salad"}},
          {{"name": "Cơm Gạo Lứt & Cá Hồi", "calories": 520, "tags": ["Omega-3", "Ít carb"], "image_query": "salmon brown rice bowl"}}
        ]
        """
        
        # --- RAG STEP 3: GENERATE ---
        response = gemini_model.generate_content(prompt)
        
        clean_json_string = response.text.strip().replace("```json", "").replace("```", "")
        suggestion_list = json.loads(clean_json_string)
        
        if suggestion_list:
            user.last_suggestion = f"Meal: {suggestion_list[0]['name']}, Calories: {suggestion_list[0]['calories']}"
            db.session.commit()
            
        return suggestion_list
        
    except Exception as e:
        print(f"Error generating suggestion JSON: {e}")
        user.last_suggestion = None
        db.session.commit()
        return [{"name": "Không thể tải gợi ý", "calories": 0, "tags": ["Lỗi"], "image_query": "error icon"}]

# --- Page Routes ---

@app.route('/add_meal', methods=['POST'])
def add_meal():
    # 1. Lấy thông tin từ form
    meal_type = request.form.get('meal_type') # morning, lunch, dinner, snack
    name = request.form.get('name')
    calories = request.form.get('calories')
    unit = request.form.get('unit') # Ví dụ: "1 ổ", "1 phần"
    
    # 2. Xử lý ảnh (Auto-crop)
    image_filename = 'default_food.jpg' # Ảnh mặc định
    
    if 'image' in request.files:
        file = request.files['image']
        if file and file.filename != '':
            # Tạo tên file duy nhất (dùng thời gian hiện tại)
            ext = file.filename.rsplit('.', 1)[1].lower()
            filename = f"{int(time.time())}_{secure_filename(name)}.{ext}"
            
            # Gọi hàm xử lý ảnh
            process_image(file, app.config['UPLOAD_FOLDER'], filename)
            image_filename = filename

    # 3. Lưu vào Database
    # (Tại đây bạn thêm code lưu vào DB của bạn, ví dụ:)
    # new_meal = Meal(name=name, calories=calories, unit=unit, image=image_filename, type=meal_type)
    # db.session.add(new_meal)
    # db.session.commit()
    
    print(f"Đã thêm: {name} - {calories}kcal vào bữa {meal_type}") # Debug
    
    return redirect(url_for('meals_page'))
                    
@app.route('/')
@login_required
def index():
    """Main dashboard page."""
    
    # 1. Get Dashboard Stats
    stats = get_dashboard_data(current_user.id)

    # 2. Get Initial Suggestion LIST
    suggestion_list = generate_suggestion(current_user, stats['total_calories_today'])
    
    # 3. Get Chat History (for the new AI Widget preview)
    last_ai_message = ChatHistory.query.filter_by(
        user_id=current_user.id,
        role='ai'
    ).order_by(
        ChatHistory.timestamp.desc()
    ).first()
    
    if last_ai_message:
        # Clean markdown
        import re
        raw_text = last_ai_message.message.split('\n')[0]
        clean_text = re.sub(r'[\*_]', '', raw_text)
        if len(clean_text) > 80:
            last_message_text = clean_text[:80] + "..."
        else:
            last_message_text = clean_text
    else:
        last_message_text = "Chào bạn! Chụp ảnh bữa ăn để bắt đầu."

    # 4. Get Chat History (for mobile modal if needed)
    raw_chats = ChatHistory.query.filter_by(
        user_id=current_user.id
    ).order_by(
        ChatHistory.timestamp.asc()
    ).limit(50).all()
    
    chats = []
    for chat_item in raw_chats:
        message_html = markdown.markdown(chat_item.message) if chat_item.role == 'ai' else chat_item.message
        chats.append({'role': chat_item.role, 'message_html': message_html})

    return render_template(
        'index.html', 
        user=current_user,
        chats=chats,
        calorie_distribution=stats['calorie_distribution'],
        total_calories_today=stats['total_calories_today'],
        suggestions=suggestion_list,
        last_ai_message=last_message_text
    )

@app.route('/chat')
@login_required
def chat():
    """Renders the dedicated chat.html page."""
    raw_chats = ChatHistory.query.filter_by(
        user_id=current_user.id
    ).order_by(
        ChatHistory.timestamp.asc()
    ).all()
    chats = []
    for chat_item in raw_chats:
        if chat_item.role == 'user':
            message_html = chat_item.message
        else:
            message_html = markdown.markdown(chat_item.message)
        chats.append({'role': chat_item.role, 'message_html': message_html})
    return render_template('chat.html', chats=chats, user=current_user)

@app.route('/profile')
@login_required
def profile():
    """Render the new profile/settings page."""
    return render_template('profile.html', user=current_user)

@app.route('/login', methods=['GET', 'POST'])
def login():
    """Login and Registration page."""
    if current_user.is_authenticated:
        return redirect(url_for('index'))
    if request.method == 'POST':
        if 'login' in request.form:
            username = request.form.get('username')
            password = request.form.get('password')
            user = User.query.filter_by(username=username).first()
            if user and bcrypt.check_password_hash(user.password, password):
                login_user(user, remember=True)
                return redirect(url_for('index'))
            else:
                flash('Login Unsuccessful. Please check username and password.', 'danger')
        elif 'register' in request.form:
            username = request.form.get('reg_username')
            password = request.form.get('reg_password')
            if User.query.filter_by(username=username).first():
                flash('Username already exists.', 'danger')
                return redirect(url_for('login'))
            hashed_password = bcrypt.generate_password_hash(password).decode('utf-8')
            new_user = User(username=username, password=hashed_password)
            db.session.add(new_user)
            db.session.commit()
            flash('Account created! You can now log in.', 'success')
            return redirect(url_for('login'))
    return render_template('login.html')

@app.route('/logout')
@login_required
def logout():
    logout_user()
    return redirect(url_for('login'))

# --- API Endpoints ---

@app.route('/api/dashboard_stats', methods=['GET'])
@api_login_required
def api_dashboard_stats():
    """Returns all dashboard data as JSON."""
    stats = get_dashboard_data(current_user.id)
    stats['quick_stats'] = {
        'current_water_ml': current_user.current_water_ml,
        'target_water_ml': current_user.target_water_ml,
        'current_sleep_hours': current_user.current_sleep_hours,
        'target_sleep_hours': current_user.target_sleep_hours,
        'current_workout_minutes': current_user.current_workout_minutes,
        'target_workout_minutes': current_user.target_workout_minutes
    }
    return jsonify(stats)

@app.route('/api/get_suggestion', methods=['GET'])
@api_login_required
def api_get_suggestion():
    """Returns a JSON list of suggestion objects."""
    stats = get_dashboard_data(current_user.id)
    suggestion_list = generate_suggestion(current_user, stats['total_calories_today'])
    return jsonify({'suggestions': suggestion_list})

@app.route('/api/body_fat_log', methods=['GET'])
@api_login_required
def api_body_fat_log():
    """API for the body fat line chart."""
    period = request.args.get('period', '7d')
    now = datetime.utcnow()
    
    if period == '7d':
        start_date = now - timedelta(days=7)
        logs = BodyFatLog.query.filter(
            BodyFatLog.user_id == current_user.id,
            BodyFatLog.timestamp >= start_date
        ).order_by(BodyFatLog.timestamp.asc()).all()
        
        labels = [log.timestamp.strftime('%a') for log in logs]
        data = [log.percentage for log in logs]

    elif period == '30d':
        start_date = now - timedelta(days=30)
        logs = db.session.query(
            func.strftime('%Y-%m-%d', BodyFatLog.timestamp).label('day'),
            func.avg(BodyFatLog.percentage).label('avg_fat')
        ).filter(
            BodyFatLog.user_id == current_user.id,
            BodyFatLog.timestamp >= start_date
        ).group_by('day').order_by('day').all()
        
        labels = [datetime.strptime(log.day, '%Y-%m-%d').strftime('%m-%d') for log in logs]
        data = [round(log.avg_fat, 2) for log in logs]
        
    else:
        return jsonify({'error': 'Invalid period'}), 400

    return jsonify({'labels': labels, 'data': data})


@app.route('/api/get_recommendation', methods=['POST'])
@api_login_required
def get_recommendation():
    """API endpoint for TEXT-ONLY AI chat."""
    if not gemini_model:
        return jsonify({'error': 'AI model not available'}), 503
    user_prompt = request.json.get('prompt')
    if not user_prompt:
        return jsonify({'error': 'No prompt provided.'}), 400
    
    user_message_raw = user_prompt
    try:
        user_chat = ChatHistory(role='user', message=user_message_raw, user_id=current_user.id)
        db.session.add(user_chat)
        db.session.commit()
    except Exception as e:
        print(f"Error saving user chat: {e}")
        db.session.rollback()

    bmi = current_user.calculate_bmi()
    last_suggestion = current_user.last_suggestion or "No suggestion has been generated yet."
    body_fat_context = get_recent_body_fat_logs(current_user.id)
    system_prompt = f"""
    You are "Clove," a helpful student diet assistant. 
    **Format all your responses using Markdown.**
    Here is the user's health profile:
    - BMI: {bmi}, Goals: {current_user.goals}
    - Allergies/Restrictions: {current_user.allergies}
    - Recent Body Fat Data: "{body_fat_context}"
    **CONTEXT: THE LAST SUGGESTION YOU (CLOVE) GAVE THE USER ON THE DASHBOARD:**
    "{last_suggestion}"
    IMPORTANT: The user might ask about the suggestion OR their body fat. 
    Use all this context to provide a relevant and intelligent answer.
    Now, please answer the user's request:
    """
    try:
        if not gemini_model:
            return jsonify({'error': 'AI model not available'}), 503
        full_prompt = f"{system_prompt}\n\nUser: {user_prompt}"
        response = gemini_model.generate_content(full_prompt)
        ai_response_text = response.text

        try:
            ai_chat = ChatHistory(role='ai', message=ai_response_text, user_id=current_user.id)
            db.session.add(ai_chat)
            db.session.commit()
        except Exception as e:
            print(f"Error saving AI chat: {e}")
            db.session.rollback()
        
        html_response = markdown.markdown(ai_response_text)
        return jsonify({'response': html_response}) 
        
    except Exception as e:
        print(f"Gemini API error: {e}")
        return jsonify({'error': 'Failed to get AI recommendation.'}), 500

@app.route('/api/analyze_image', methods=['POST'])
@api_login_required
def analyze_image():
    """API endpoint for analyzing a single food image."""
    if not gemini_model:
        return jsonify({'error': 'AI model not configured.'}), 503
    if 'image' not in request.files:
        return jsonify({'error': 'No image provided.'}), 400
    image_file = request.files['image']
    if not image_file:
        return jsonify({'error': 'No image provided.'}), 400
    
    try:
        image_bytes = image_file.read()
        img = PIL.Image.open(io.BytesIO(image_bytes))

        # Create thumbnail for chat
        img_thumb = img.copy()
        img_thumb.thumbnail((200, 200)) 
        thumb_io = io.BytesIO()
        if img_thumb.mode == 'RGBA':
            img_thumb = img_thumb.convert('RGB')
        img_thumb.save(thumb_io, format='JPEG', quality=85)
        thumb_b64 = base64.b64encode(thumb_io.getvalue()).decode('utf-8')

        # Save user's image upload message
        user_message_html = f"""
            <img src="data:image/jpeg;base64,{thumb_b64}" alt="Food image upload" class="chat-image-preview">
        """
        user_chat = ChatHistory(
            role='user', message=user_message_html, user_id=current_user.id
        )
        db.session.add(user_chat)
        db.session.commit()

        # --- AI Analysis Prompt ---
        base_prompt = """
        Analyze this food image and provide:
        1. A single-line dish name. 2. Estimated calories.
        3. Estimated macronutrients (protein, carbs, fat in grams).
        4. A short 1-2 sentence health insight.
        Format the numerical data in a way that can be easily parsed:
        DISH NAME: [Dish Name] CALORIES: [number]
        PROTEIN: [number]g CARBS: [number]g FAT: [number]g
        """
        prompt_parts = [
            base_prompt, f"\n\nUser profile:",
            f"- Goals: {current_user.goals}",
            f"- Allergies: {current_user.allergies}",
            f"- Current Weight: {current_user.weight_kg}kg",
            "Please consider these factors in your analysis.", img
        ]
        
        response = gemini_model.generate_content(prompt_parts)
        analysis_text = response.text
        
        import re
        calories = float(re.search(r'CALORIES:\s*(\d+)', analysis_text, re.IGNORECASE).group(1)) if re.search(r'CALORIES:\s*(\d+)', analysis_text, re.IGNORECASE) else 0
        protein = float(re.search(r'PROTEIN:\s*(\d+)g', analysis_text, re.IGNORECASE).group(1)) if re.search(r'PROTEIN:\s*(\d+)g', analysis_text, re.IGNORECASE) else 0
        carbs = float(re.search(r'CARBS:\s*(\d+)g', analysis_text, re.IGNORECASE).group(1)) if re.search(r'CARBS:\s*(\d+)g', analysis_text, re.IGNORECASE) else 0
        fat = float(re.search(r'FAT:\s*(\d+)g', analysis_text, re.IGNORECASE).group(1)) if re.search(r'FAT:\s*(\d+)g', analysis_text, re.IGNORECASE) else 0
        name_match = re.search(r'DISH NAME:\s*(.*)', analysis_text, re.IGNORECASE)
        if name_match:
            food_name = name_match.group(1).strip()
        else:
            food_name = analysis_text.split('\n')[0].strip()

        # Save the AI analysis in chat history
        ai_chat = ChatHistory(
            role='ai', message=analysis_text, user_id=current_user.id
        )
        db.session.add(ai_chat)
        db.session.commit()
        
        return jsonify({
            'response_html': markdown.markdown(analysis_text),
            'response_markdown': analysis_text,
            'nutrition': {
                'calories': calories, 'protein': protein,
                'carbs': carbs, 'fat': fat
            },
            'foodName': food_name
        })
    except Exception as e:
        print(f"Gemini API (image) error: {e}")
        db.session.rollback()
        return jsonify({'error': str(e)}), 500

@app.route('/api/log_analyzed_meal', methods=['POST'])
@api_login_required
def log_analyzed_meal():
    """Logs a meal after the user has confirmed the meal type."""
    try:
        data = request.json
        food_name = data.get('foodName')
        meal_type = data.get('mealType')
        nutrition = data.get('nutrition')
        analysis = data.get('analysis')
        if not all([food_name, meal_type, nutrition, analysis]):
            return jsonify({'error': 'Incomplete meal data provided.'}), 400
        meal_log = MealLog(
            food_eaten=food_name,
            calories=nutrition.get('calories', 0),
            protein=nutrition.get('protein', 0),
            carbs=nutrition.get('carbs',0),
            fat=nutrition.get('fat', 0),
            analysis=analysis,
            meal_time=meal_type,
            user_id=current_user.id,
            timestamp=datetime.utcnow()
        )
        db.session.add(meal_log)
        db.session.commit()
        confirmation_msg = ChatHistory(
            role='ai',
            message=f"✅ **{food_name}** ({meal_type.capitalize()}) has been logged successfully! Your dashboard is updated.",
            user_id=current_user.id
        )
        db.session.add(confirmation_msg)
        db.session.commit()
        return jsonify({
            'success': True, 
            'message': 'Meal logged successfully!',
            'confirmation_html': markdown.markdown(confirmation_msg.message)
        })
    except Exception as e:
        print(f"Error logging analyzed meal: {e}")
        db.session.rollback()
        return jsonify({'error': 'Failed to log meal.'}), 500

# --- NEW: Avatar Upload Endpoint ---
@app.route('/api/upload_avatar', methods=['POST'])
@api_login_required
def upload_avatar():
    """Handle avatar image upload."""
    if 'avatar' not in request.files:
        return jsonify({'error': 'No file part'}), 400
    file = request.files['avatar']
    if file.filename == '':
        return jsonify({'error': 'No selected file'}), 400
    if file and allowed_file(file.filename):
        # Create unique filename to avoid cache issues
        filename = secure_filename(f"user_{current_user.id}_{int(datetime.utcnow().timestamp())}.jpg")
        
        # Save file
        file.save(os.path.join(app.config['UPLOAD_FOLDER'], filename))
        
        # Update DB
        current_user.avatar = filename
        db.session.commit()
        
        return jsonify({'success': True, 'avatar_url': url_for('static', filename=f'profile_pics/{filename}')})
    
    return jsonify({'error': 'File type not allowed'}), 400

@app.route('/api/update_profile', methods=['POST'])
@api_login_required
def update_profile():
    """ 
    API endpoint to update user profile from the NEW /profile page.
    """
    try:
        data = request.form
        user = current_user
        
        # Personal Info
        user.email = data.get('email')
        user.phone_number = data.get('phone_number')
        if data.get('date_of_birth'):
            dob = data.get('date_of_birth')
            if dob:
                user.date_of_birth = datetime.strptime(dob, '%Y-%m-%d').date()
            else:
                user.date_of_birth = None
                
        user.gender = data.get('gender')
        
        # Body Stats
        user.height_cm = float(data.get('height_cm', user.height_cm or 0))
        new_weight = float(data.get('weight_kg', user.weight_kg or 0))
        if new_weight != user.weight_kg:
            user.weight_kg = new_weight
            user.last_weight_update = datetime.utcnow()
            
        weight_goal_raw = data.get('weight_goal')
        user.weight_goal = float(weight_goal_raw) if weight_goal_raw else None
        
        target_calories_raw = data.get('target_calories')
        user.target_calories = float(target_calories_raw) if target_calories_raw else 2000.0
        
        # Preferences & Restrictions
        user.favorite_foods = data.get('favorite_foods')
        user.diet_plan = data.get('diet_plan')
        user.allergies = data.get('allergies')
        user.food_avoidances = data.get('food_avoidances')
        
        # Settings Toggles
        user.notifications_enabled = 'notifications_enabled' in data
        user.dark_mode_enabled = 'dark_mode_enabled' in data
        
        # Check for and save new body fat entry
        new_body_fat = data.get('body_fat_percentage')
        if new_body_fat:
            try:
                fat_log = BodyFatLog(
                    percentage=float(new_body_fat),
                    user_id=current_user.id,
                    timestamp=datetime.utcnow()
                )
                db.session.add(fat_log)
            except ValueError:
                pass 

        db.session.commit()
        
        return jsonify({
            'success': True, 
            'message': 'Hồ sơ đã được cập nhật!'
        })
        
    except Exception as e:
        print(f"Error updating profile: {e}")
        db.session.rollback()
        return jsonify({'success': False, 'error': 'Failed to update profile.'}), 500
@app.route('/api/change_password', methods=['POST'])
@api_login_required
def change_password():
    """API endpoint to change user password."""
    data = request.json
    old_password = data.get('old_password')
    new_password = data.get('new_password')

    if not old_password or not new_password:
        return jsonify({'success': False, 'error': 'Vui lòng nhập đầy đủ thông tin.'}), 400

    # Verify old password
    if not bcrypt.check_password_hash(current_user.password, old_password):
        return jsonify({'success': False, 'error': 'Mật khẩu cũ không chính xác.'}), 400

    # Update to new password
    hashed_password = bcrypt.generate_password_hash(new_password).decode('utf-8')
    current_user.password = hashed_password
    db.session.commit()

    return jsonify({'success': True, 'message': 'Đổi mật khẩu thành công!'})

@app.route('/api/update_settings', methods=['POST'])
@api_login_required
def update_settings():
    return jsonify({'success': True, 'message': 'Setting handled by main profile update.'})

@app.route('/meals')
@login_required
def meals_page():
    """Renders the detailed Meal Tracking page."""
    today_start = datetime.combine(datetime.utcnow().date(), time.min)
    today_end = datetime.combine(datetime.utcnow().date(), time.max)

    # 1. Lấy tất cả log ăn uống hôm nay
    logs = MealLog.query.filter(
        MealLog.user_id == current_user.id,
        MealLog.timestamp >= today_start,
        MealLog.timestamp <= today_end
    ).all()

    # 2. Khởi tạo cấu trúc dữ liệu
    meals_data = {
        'morning': {'items': [], 'calories': 0},
        'noon': {'items': [], 'calories': 0},
        'evening': {'items': [], 'calories': 0},
        'snack': {'items': [], 'calories': 0}
    }
    
    total_macros = {'protein': 0, 'carbs': 0, 'fat': 0}
    total_calories = 0

    # 3. Phân loại dữ liệu
    for log in logs:
        # Map meal_time từ DB sang key hiển thị
        m_time = log.meal_time if log.meal_time in meals_data else 'snack'
        
        meals_data[m_time]['items'].append(log)
        meals_data[m_time]['calories'] += log.calories
        
        total_calories += log.calories
        total_macros['protein'] += log.protein
        total_macros['carbs'] += log.carbs
        total_macros['fat'] += log.fat

    # 4. Tính toán mục tiêu 
    # Trong thực tế nên lưu target macro vào User model
    target_cals = current_user.target_calories
    macro_targets = {
        'carbs': (target_cals * 0.5) / 4,
        'protein': (target_cals * 0.3) / 4,
        'fat': (target_cals * 0.2) / 9
    }

    return render_template(
        'meal.html',
        user=current_user,
        meals=meals_data,
        total_calories=total_calories,
        macros=total_macros,
        macro_targets=macro_targets
    )
# --- Run the App ---
if __name__ == '__main__':
    app.run(debug=True)