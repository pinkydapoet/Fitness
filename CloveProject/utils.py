# utils.py
import os
from PIL import Image

def process_image(file_storage, upload_folder, filename):
    """
    Nhận file ảnh, cắt thành hình vuông (center crop), 
    resize về 300x300 và lưu vào server.
    """
    try:
        # 1. Mở ảnh
        img = Image.open(file_storage)
        
        # Chuyển đổi màu nếu là ảnh PNG/RGBA để tránh lỗi khi lưu JPG
        if img.mode in ("RGBA", "P"):
            img = img.convert("RGB")

        # 2. Thuật toán Center Crop (Cắt hình vuông ở giữa)
        width, height = img.size
        new_size = min(width, height) # Lấy cạnh ngắn nhất làm chuẩn
        
        left = (width - new_size) / 2
        top = (height - new_size) / 2
        right = (width + new_size) / 2
        bottom = (height + new_size) / 2

        img = img.crop((left, top, right, bottom))
        
        # 3. Resize về kích thước nhẹ (300x300) để load web nhanh
        img = img.resize((300, 300), Image.Resampling.LANCZOS)
        
        # 4. Lưu file
        file_path = os.path.join(upload_folder, filename)
        img.save(file_path, quality=90) # Quality 90 để ảnh nét
        return True
    except Exception as e:
        print(f"Lỗi xử lý ảnh: {e}")
        return False