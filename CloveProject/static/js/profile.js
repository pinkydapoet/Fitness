// static/js/profile.js

document.addEventListener('DOMContentLoaded', () => {

    // --- Avatar Upload Logic ---
    const avatarInput = document.getElementById('avatar-upload');
    const avatarBtn = document.getElementById('trigger-avatar-upload');
    const avatarDisplay = document.getElementById('profile-image-display');

    if (avatarBtn && avatarInput) {
        avatarBtn.addEventListener('click', () => { avatarInput.click(); });

        avatarInput.addEventListener('change', async () => {
            if (avatarInput.files && avatarInput.files[0]) {
                const file = avatarInput.files[0];
                const formData = new FormData();
                formData.append('avatar', file);
                avatarDisplay.style.opacity = '0.5';

                try {
                    const response = await fetch('/api/upload_avatar', { method: 'POST', body: formData });
                    const data = await response.json();
                    if (response.ok) {
                        avatarDisplay.src = data.avatar_url;
                        showToast('Ảnh đại diện đã được cập nhật!');
                    } else {
                        showToast(data.error || 'Lỗi khi tải ảnh lên.', 'danger');
                    }
                } catch (error) {
                    console.error('Error:', error);
                    showToast('Lỗi kết nối.', 'danger');
                } finally {
                    avatarDisplay.style.opacity = '1';
                }
            }
        });
    }

    // --- Tag Logic (Favorite Foods) ---
    const foodContainer = document.getElementById('favorite-foods-container');
    const foodInput = document.getElementById('favorite_foods_input');
    const addFoodBtn = document.getElementById('add-food-btn');

    if (foodContainer && foodInput && addFoodBtn) {
        renderTags();
        addFoodBtn.addEventListener('click', () => {
            const newFood = prompt("Nhập tên món ăn yêu thích:");
            if (newFood && newFood.trim()) {
                const currentFoods = foodInput.value ? foodInput.value.split(',').map(s => s.trim()) : [];
                if (!currentFoods.some(f => f.toLowerCase() === newFood.trim().toLowerCase())) {
                    currentFoods.push(newFood.trim());
                    foodInput.value = currentFoods.join(', ');
                    renderTags();
                }
            }
        });
    }
    function renderTags() {
        if (!foodContainer || !foodInput) return;
        foodContainer.innerHTML = '';
        const foods = foodInput.value ? foodInput.value.split(',').map(s => s.trim()) : [];
        foods.forEach(food => {
            if(!food) return;
            const tag = document.createElement('span');
            tag.className = 'food-tag';
            tag.innerHTML = `${food} <span class="remove-tag" title="Xóa">&times;</span>`;
            tag.querySelector('.remove-tag').addEventListener('click', () => { removeTag(food); });
            foodContainer.appendChild(tag);
        });
    }
    function removeTag(foodToRemove) {
        let foods = foodInput.value ? foodInput.value.split(',').map(s => s.trim()) : [];
        foods = foods.filter(f => f !== foodToRemove);
        foodInput.value = foods.join(', ');
        renderTags();
    }

    // --- Password Modal ---
    const changePassRow = document.getElementById('change-password-row');
    const passModal = document.getElementById('password-modal');
    const closePassBtn = document.getElementById('close-password-modal');
    const submitPassBtn = document.getElementById('submit-password-change');

    if (changePassRow && passModal) {
        // Open Modal
        changePassRow.addEventListener('click', () => {
            passModal.style.display = 'flex'; // Use flex to center if your CSS supports it, or block
        });
        
        // Close Modal
        if (closePassBtn) {
            closePassBtn.addEventListener('click', () => {
                passModal.style.display = 'none';
            });
        }
        
        // Close on click outside
        window.addEventListener('click', (e) => {
            if (e.target === passModal) {
                passModal.style.display = 'none';
            }
        });

       // Submit Password Change
        if (submitPassBtn) {
            submitPassBtn.addEventListener('click', async () => {
                const oldPass = document.getElementById('old-password').value;
                const newPass = document.getElementById('new-password').value;
                const confirmNewPass = document.getElementById('confirm-new-password').value; // Lấy trường mới

                if (!oldPass || !newPass || !confirmNewPass) { // Kiểm tra cả 3 trường
                    alert("Vui lòng nhập đầy đủ thông tin.");
                    return;
                }
                
                if (newPass !== confirmNewPass) { // KIỂM TRA MẬT KHẨU KHỚP
                    alert("Mật khẩu mới và mật khẩu xác nhận không khớp.");
                    return;
                }
                
                // Thêm kiểm tra độ dài tối thiểu (optional but recommended)
                if (newPass.length < 6) {
                    alert("Mật khẩu mới phải có ít nhất 6 ký tự.");
                    return;
                }

                try {
                    const response = await fetch('/api/change_password', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            old_password: oldPass,
                            new_password: newPass
                        })
                    });
                    
                    const data = await response.json();
                    
                    if (response.ok) {
                        alert("Đổi mật khẩu thành công!");
                        passModal.style.display = 'none';
                        // Clear all inputs
                        document.getElementById('old-password').value = '';
                        document.getElementById('new-password').value = '';
                        document.getElementById('confirm-new-password').value = ''; // Clear trường mới
                    } else {
                        alert(data.error || "Có lỗi xảy ra.");
                    }
                } catch (error) {
                    console.error(error);
                    alert("Lỗi kết nối.");
                }
            });
        }
    }
    // --- Main Form Submission ---
    const profileForm = document.getElementById('profile-form');
    const saveButton = document.getElementById('save-btn');
    const cancelButton = document.getElementById('cancel-btn');

    if (profileForm && saveButton) {
        saveButton.addEventListener('click', (e) => {
            e.preventDefault();
            profileForm.dispatchEvent(new Event('submit', { cancelable: true }));
        });

        profileForm.addEventListener('submit', async (e) => {
            e.preventDefault(); // CRITICAL: Stop page reload
            showToast('Đang lưu...', 'info');

            const formData = new FormData(profileForm);
            // Manually append toggles just in case
            const notif = document.getElementById('notifications-toggle');
            if (notif) formData.append('notifications_enabled', notif.checked ? 'on' : '');
            const dark = document.getElementById('dark-mode-toggle');
            if (dark) formData.append('dark_mode_enabled', dark.checked ? 'on' : '');

            try {
                const response = await fetch('/api/update_profile', { method: 'POST', body: formData });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'Error');
                showToast(data.message);
            } catch (error) { showToast(error.message, 'danger'); }
        });
    }

    if(cancelButton) {
        cancelButton.addEventListener('click', (e) => {
            e.preventDefault();
            window.location.href = '/';
        });
    }

    // --- FIX: Auto-saving Toggles ---
    const setupToggleListener = (id, fieldName) => {
        const toggle = document.getElementById(id);
        if (toggle) {
            toggle.addEventListener('change', (e) => {
                // Just trigger the background save, don't touch the form submission
                autoSaveSetting(fieldName, toggle.checked);
            });
            // Stop label clicks from doing weird things
            const label = toggle.nextElementSibling;
            if(label) label.addEventListener('click', (e) => e.stopPropagation());
        }
    };

    setupToggleListener('notifications-toggle', 'notifications_enabled');
    setupToggleListener('dark-mode-toggle', 'dark_mode_enabled');
    
    async function autoSaveSetting(settingName, settingValue) {
        // Construct full data to prevent overwriting other fields with null
        const currentForm = document.getElementById('profile-form');
        const fullData = new FormData(currentForm);
        fullData.set(settingName, settingValue ? 'on' : '');

        try {
            await fetch('/api/update_profile', { method: 'POST', body: fullData });
            console.log('Setting auto-saved:', settingName);
        } catch (error) { console.error('Error auto-saving:', error); }
    }

    function showToast(message, type = 'success') {
        const toast = document.createElement('div');
        toast.className = `toast-notification ${type}`;
        toast.textContent = message;
        document.body.appendChild(toast);
        
        toast.style.position = 'fixed';
        toast.style.bottom = '20px';
        toast.style.right = '20px';
        toast.style.padding = '12px 20px';
        toast.style.borderRadius = '8px';
        toast.style.zIndex = '9999';
        toast.style.backgroundColor = type === 'danger' ? '#FF453A' : '#238636';
        toast.style.color = 'white';
        toast.style.boxShadow = '0 4px 12px rgba(0,0,0,0.3)';
        toast.style.fontWeight = '600';
        
        setTimeout(() => { toast.remove(); }, 3000);
    }
});