// static/js/app.js
// RE-WRITTEN FOR NEW RESPONSIVE (Desktop + Mobile) "CLOVE" UI

document.addEventListener('DOMContentLoaded', () => {

    // --- Global Chart Variables ---
    let weightProgressChart, calorieDonutChart;
    let fatRateChart = null;
    let bmiRadialChart, weightRadialChart; // Mobile charts
    
    // --- Initialization ---
    initializeAllCharts();
    
    // =============================================
    // --- MOBILE CHAT MODAL CONTROLS ---
    // =============================================
    
    const chatModal = document.getElementById('chat-modal');
    const closeChatBtn = document.getElementById('chat-close-btn');
    
    // Note: The AI Widget on desktop is a link to /chat, handled natively.
    // The mobile modal is triggered by clicking the AI widget on mobile (handled via CSS media queries hiding/showing elements)
    // But we need JS to actually open the modal if the user clicks the mobile version of the widget.
    
    // However, in the provided HTML, the AI widget is an <a> tag. 
    // To support the modal on mobile, we might need to intercept the click.
    // For now, let's assume the link navigation is sufficient for both.
    // If you want the modal on mobile, we'd need a specific button or preventDefault logic.
    
    // Let's keep the close logic just in case.
    const closeChatModal = () => {
        if (chatModal) chatModal.style.display = 'none';
    };

    if (closeChatBtn) closeChatBtn.addEventListener('click', closeChatModal);

    window.addEventListener('click', (e) => {
        if (e.target === chatModal) {
            closeChatModal();
        }
    });

    // =============================================
    // --- DASHBOARD INTERACTION LOGIC ---
    // =============================================

    // --- Suggestion Refresh Button ---
    const refreshSuggestionBtn = document.getElementById('refresh-suggestion-btn');
    if (refreshSuggestionBtn) {
        refreshSuggestionBtn.addEventListener('click', updateSuggestionList);
    }

    // --- Body Fat Chart Filter Buttons ---
    const fatRateFilters = document.getElementById('fat-rate-filters');
    if (fatRateFilters) {
        fatRateFilters.addEventListener('click', (e) => {
            if (e.target.classList.contains('filter-btn')) {
                fatRateFilters.querySelectorAll('.filter-btn').forEach(btn => {
                    btn.classList.remove('active');
                });
                e.target.classList.add('active');
                const period = e.target.dataset.period;
                fetchFatRateData(period);
            }
        });
    }

    // --- Recipe Request (+ Button) Logic ---
    const suggestionListEl = document.getElementById('suggestion-list');
    if (suggestionListEl) {
        suggestionListEl.addEventListener('click', async (e) => {
            const btn = e.target.closest('.add-btn');
            if (!btn) return;

            // Get the meal name from the parent element
            const item = btn.closest('.suggestion-item');
            const mealName = item.querySelector('h4').textContent;

            if (mealName) {
                const prompt = `Cho tôi xin công thức nấu món: ${mealName}`;
                
                // Save to localStorage to pass to chat page
                localStorage.setItem('pendingChatPrompt', prompt);
                
                // Redirect to chat page
                window.location.href = '/chat';
            }
        });
    }
    
    // =============================================
    // --- MOBILE CHAT FORM LOGIC (Inside Modal) ---
    // =============================================
    
    const chatForm = document.getElementById('chat-form');
    const chatInput = document.getElementById('chat-input');
    const attachBtn = document.getElementById('attach-btn');
    const imageUpload = document.getElementById('chat-image-upload');
    const previewContainer = document.getElementById('chat-image-preview-container');
    const chatBox = document.getElementById('chat-box');
    let stagedImageFiles = [];

    if (chatInput) {
        chatInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (chatForm) chatForm.dispatchEvent(new Event('submit'));
            }
        });
    }

    if (chatForm) {
        chatForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const prompt = chatInput.value.trim();
            const hasImages = stagedImageFiles.length > 0;
            if (!prompt && !hasImages) return; 

            if (hasImages) {
                const imageFile = stagedImageFiles[0]; 
                const reader = new FileReader();
                reader.onload = (event) => {
                    addChatMessageToBox(`<img src="${event.target.result}" alt="Uploaded preview" class="chat-image-preview">`, 'user-msg');
                };
                reader.readAsDataURL(imageFile);
                clearImagePreview();
                chatInput.value = '';
                addChatMessageToBox('Clove is analyzing your meal...', 'ai-msg', true);

                const formData = new FormData();
                formData.append('image', imageFile);
                try {
                    const response = await fetch('/api/analyze_image', { method: 'POST', body: formData });
                    removeThinkingMessage();
                    if (!response.ok) throw new Error((await response.json()).error);
                    const data = await response.json();
                    addChatMessageToBox(data.response_html, 'ai-msg');
                    addMealTypeSelector(data);
                } catch (error) {
                    removeThinkingMessage();
                    addChatMessageToBox(`Sorry, I had trouble analyzing that: ${error.message}`, 'ai-msg');
                }
            } else if (prompt) {
                addChatMessageToBox(`<p>${prompt.replace(/\n/g, '<br>')}</p>`, 'user-msg');
                chatInput.value = '';
                addChatMessageToBox('Clove is thinking...', 'ai-msg', true);
                try {
                    const response = await fetch('/api/get_recommendation', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ prompt: prompt })
                    });
                    removeThinkingMessage();
                    if (!response.ok) throw new Error((await response.json()).error);
                    const data = await response.json();
                    addChatMessageToBox(data.response, 'ai-msg');
                } catch (error) {
                    removeThinkingMessage();
                    addChatMessageToBox(`Sorry, I had trouble connecting: ${error.message}`, 'ai-msg');
                }
            }
        });
    }
    
    // Event Delegation for Meal Log Buttons inside Chat
    const modalChatBox = document.getElementById('chat-box');
    if (modalChatBox) {
        modalChatBox.addEventListener('click', async (e) => {
            if (e.target.classList.contains('meal-type-btn')) {
                e.preventDefault();
                const button = e.target;
                const buttonContainer = button.parentElement;
                
                buttonContainer.querySelectorAll('.meal-type-btn').forEach(btn => btn.disabled = true);
                button.textContent = 'Logging...';
                
                try {
                    const response = await fetch('/api/log_analyzed_meal', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            mealType: button.dataset.mealType,
                            foodName: button.dataset.foodName,
                            nutrition: JSON.parse(button.dataset.nutrition),
                            analysis: button.dataset.analysis
                        })
                    });
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.error);
                    
                    buttonContainer.parentElement.remove();
                    addChatMessageToBox(data.confirmation_html, 'ai-msg');
                    
                    // --- UPDATE BACKGROUND DASHBOARD ---
                    await updateAllDashboardData();
                    
                } catch (error) {
                    buttonContainer.querySelectorAll('.meal-type-btn').forEach(btn => btn.disabled = false);
                    button.textContent = `Error. Retry?`;
                    addChatMessageToBox(`Sorry, I couldn't log that: ${error.message}`, 'ai-msg');
                }
            }
        });
    }

    // --- Chat Image Preview Logic ---
    if (attachBtn) attachBtn.addEventListener('click', (e) => { e.preventDefault(); imageUpload.click(); });
    if (imageUpload) imageUpload.addEventListener('change', (e) => {
        e.preventDefault();
        if (imageUpload.files && imageUpload.files.length > 0) {
            if (imageUpload.files.length > 1) alert('Please upload one image at a time.');
            stagedImageFiles = Array.from(imageUpload.files).slice(0, 1);
            showImagePreviews(stagedImageFiles);
        }
    });
    function showImagePreviews(files) {
        if (!previewContainer) return;
        previewContainer.innerHTML = '';
        previewContainer.classList.remove('hidden');
        
        // Create close button dynamically
        const clearBtn = document.createElement('button');
        clearBtn.id = 'remove-image-btn';
        clearBtn.type = 'button';
        clearBtn.innerHTML = '&times;';
        clearBtn.className = 'chat-form-btn'; // Re-use existing class
        clearBtn.style.position = 'absolute';
        clearBtn.style.top = '5px';
        clearBtn.style.right = '5px';
        clearBtn.style.background = 'rgba(255,255,255,0.8)';
        clearBtn.onclick = clearImagePreview;
        previewContainer.appendChild(clearBtn);

        files.forEach(file => {
            const previewWrapper = document.createElement('div');
            previewWrapper.className = 'image-preview-wrapper';
            const img = document.createElement('img');
            img.className = 'chat-image-preview';
            const reader = new FileReader();
            reader.onload = (e) => { img.src = e.target.result; };
            reader.readAsDataURL(file);
            previewWrapper.appendChild(img);
            previewContainer.appendChild(previewWrapper);
        });
    }
    function clearImagePreview() {
        stagedImageFiles = [];
        imageUpload.value = '';
        if (previewContainer) {
            previewContainer.innerHTML = '';
            previewContainer.classList.add('hidden');
        }
    }
    
    // --- Chat Helper Functions ---
    function addMealTypeSelector(analysisData) {
        const nutritionJson = JSON.stringify(analysisData.nutrition);
        const buttonsHtml = `
            <div class="meal-selector-question">What meal was this?</div>
            <div class="meal-selector-buttons">
                <button class="button secondary meal-type-btn" 
                        data-meal-type="morning" data-food-name="${escapeHTML(analysisData.foodName)}"
                        data-analysis="${escapeHTML(analysisData.response_markdown)}" data-nutrition='${escapeHTML(nutritionJson)}'>
                    🍳 Breakfast
                </button>
                <button class="button secondary meal-type-btn" 
                        data-meal-type="noon" data-food-name="${escapeHTML(analysisData.foodName)}"
                        data-analysis="${escapeHTML(analysisData.response_markdown)}" data-nutrition='${escapeHTML(nutritionJson)}'>
                    ☀️ Lunch
                </button>
                <button class="button secondary meal-type-btn" 
                        data-meal-type="evening" data-food-name="${escapeHTML(analysisData.foodName)}"
                        data-analysis="${escapeHTML(analysisData.response_markdown)}" data-nutrition='${escapeHTML(nutritionJson)}'>
                    🌙 Dinner
                </button>
            </div>
        `;
        addChatMessageToBox(buttonsHtml, 'ai-msg');
    }
    function addChatMessageToBox(message, className, isThinking = false) {
        const chatBoxes = document.querySelectorAll('.chat-modal-box-history, #chat-box');
        if (chatBoxes.length === 0) return;
        chatBoxes.forEach(box => {
            const msgDiv = document.createElement('div');
            msgDiv.className = className;
            if (isThinking) {
                msgDiv.id = 'thinking-message';
                msgDiv.textContent = message;
            } else {
                msgDiv.innerHTML = message;
            }
            box.appendChild(msgDiv);
            box.scrollTop = box.scrollHeight;
        });
    }
    function removeThinkingMessage() {
        const thinkingMsgs = document.querySelectorAll('#thinking-message');
        thinkingMsgs.forEach(msg => msg.remove());
    }
    
    // =============================================
    // --- AJAX DASHBOARD UPDATE FUNCTIONS ---
    // =============================================

    async function updateAllDashboardData() {
        try {
            // 1. Get new dashboard stats
            const statsResponse = await fetch('/api/dashboard_stats');
            if (!statsResponse.ok) throw new Error('Failed to fetch stats.');
            const stats = await statsResponse.json();
            
            // 2. Update global data and charts
            if (typeof appData !== 'undefined') {
                 appData.today.total_calories = stats.total_calories_today;
            }
            updateCalorieDonutChart(stats.calorie_distribution);
            
            // 3. Update suggestion list
            await updateSuggestionList();
            
            // 4. Update fat chart
            await fetchFatRateData('7d');
            
            showToast('Dashboard updated!');

        } catch (error) {
            console.error('Error updating dashboard:', error);
        }
    }
    
    async function updateSuggestionList() {
        const suggestionListEl = document.getElementById('suggestion-list');
        if (!suggestionListEl) return;
        
        // suggestionListEl.innerHTML = "<p>Đang tải gợi ý mới...</p>";
        
        try {
            const response = await fetch('/api/get_suggestion');
            if (!response.ok) throw new Error('Failed to fetch suggestions.');
            
            const data = await response.json();
            suggestionListEl.innerHTML = ""; // Clear "Loading..."
            
            if (data.suggestions && data.suggestions.length > 0) {
                data.suggestions.forEach(meal => {
                    let tagClasses = '';
                    if (meal.tags && meal.tags.length > 0) {
                        meal.tags.forEach(tag => {
                            let tagClass = 'tag-secondary';
                            if (tag.toLowerCase().includes('protein')) tagClass = 'tag-green';
                            else if (tag.toLowerCase().includes('carb')) tagClass = 'tag-blue';
                            tagClasses += `<span class="tag ${tagClass}">${tag}</span>`;
                        });
                    }
                    const mealHtml = `
                        <div class="suggestion-item">
                            <img src="https://via.placeholder.com/60x60?text=${encodeURIComponent(meal.image_query)}" alt="${meal.name}">
                            <div class="suggestion-info">
                                <h4>${meal.name}</h4>
                                <p>${meal.calories} kcal${meal.tags && meal.tags[0] ? ' • ' + meal.tags[0] : ''}</p>
                                <div class="tags">${tagClasses}</div>
                            </div>
                            <button class="icon-btn add-btn get-recipe-btn" data-meal-name="${meal.name}" title="Lấy công thức">
                                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                            </button>
                        </div>
                    `;
                    suggestionListEl.insertAdjacentHTML('beforeend', mealHtml);
                });
            } else {
                suggestionListEl.innerHTML = "<p>Không có gợi ý nào vào lúc này.</p>";
            }
            
        } catch (error) {
            console.error('Error updating suggestions:', error);
            suggestionListEl.innerHTML = `<p style="color: var(--pink-accent);">${error.message}</p>`;
        }
    }

    // =============================================
    // --- CHART DRAWING FUNCTIONS ---
    // =============================================

    function initializeAllCharts() {
        // Data passed from Flask via inline <script> tag
        // Fallback if appData is missing
        const CALORIE_DIST = (typeof appData !== 'undefined') ? appData.calorie_distribution : {morning: 0, noon: 0, evening: 0};
        const CALORIE_GOAL = (typeof appData !== 'undefined') ? appData.user.target_calories : 2000;

        // 1. Draw Calorie Donut Chart
        calorieDonutChart = createCalorieDonutChart(CALORIE_DIST, CALORIE_GOAL);
        
        // 2. Initialize Body Fat Line Chart
        initializeFatRateChart();

        // 3. Initialize Weight Progress Line Chart
        initializeWeightChart(); 
        
        // 4. Initialize Mobile Radial Charts (if elements exist)
        createMobileRadialCharts();
        
        // 5. Initial text update
        updateCalorieDonutChart(CALORIE_DIST);
    }
    
    function createMobileRadialCharts() {
        const bmiCtx = document.getElementById('bmiRadialChart');
        const weightCtx = document.getElementById('weightRadialChart');
        
        if (bmiCtx && typeof appData !== 'undefined') {
            const BMI_VALUE = appData.user.current_bmi;
            const BMI_MAX = 40;
            let dataValue = BMI_VALUE;
            let remainderValue = Math.max(0, BMI_MAX - dataValue);
            let colors = ['#30D158', '#FFCC00', '#FF9F0A', '#FF2D55']; 
            let thresholds = [0, 18.5, 25, 30];
            let activeColor = colors[0];
            if (dataValue >= thresholds[3]) activeColor = colors[3];
            else if (dataValue >= thresholds[2]) activeColor = colors[2];
            else if (dataValue >= thresholds[1]) activeColor = colors[1];
            
            new Chart(bmiCtx.getContext('2d'), {
                type: 'doughnut',
                data: { datasets: [{ data: [dataValue, remainderValue], backgroundColor: [activeColor, '#3A3A4A'], borderWidth: 0, borderRadius: 20 }] },
                options: { responsive: true, maintainAspectRatio: false, cutout: '80%', plugins: { legend: { display: false }, tooltip: { enabled: false } }, events: [] }
            });
        }
        
        if (weightCtx && typeof appData !== 'undefined') {
            const WEIGHT_VALUE = appData.user.current_weight;
            const WEIGHT_GOAL = appData.user.target_weight;
            let dataValue = WEIGHT_VALUE;
            let remainderValue = Math.max(0, WEIGHT_GOAL - dataValue);
            let activeColor = '#0A84FF';
            
            new Chart(weightCtx.getContext('2d'), {
                type: 'doughnut',
                data: { datasets: [{ data: [dataValue, remainderValue], backgroundColor: [activeColor, '#3A3A4A'], borderWidth: 0, borderRadius: 20 }] },
                options: { responsive: true, maintainAspectRatio: false, cutout: '80%', plugins: { legend: { display: false }, tooltip: { enabled: false } }, events: [] }
            });
        }
    }

    // --- FIXED: Calorie Donut Chart Function ---
    function createCalorieDonutChart(distribution, totalTarget) {
        const ctx = document.getElementById('calorieDonutChart');
        if (!ctx) return null;

        const { morning, noon, evening } = distribution;
        const totalEaten = morning + noon + evening;
        const validTarget = totalTarget > 0 ? totalTarget : 2000;
        const remaining = Math.max(0, validTarget - totalEaten);
        
        let data, colors;

        if (totalEaten === 0) {
            data = [1];
            colors = ['#30363D']; // Dark gray
        } else {
            data = [morning, noon, evening, remaining];
            colors = ['#FF9F0A', '#D29922', '#F778BA', '#30363D']; 
        }

        return new Chart(ctx.getContext('2d'), {
            type: 'doughnut',
            data: {
                labels: ['Sáng', 'Trưa', 'Tối', 'Còn lại'],
                datasets: [{
                    data: data,
                    backgroundColor: colors,
                    borderWidth: 0,
                    borderRadius: 3,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '75%',
                plugins: {
                    legend: { display: false },
                    tooltip: { enabled: totalEaten > 0 }
                }
            }
        });
    }

    function updateCalorieDonutChart(distribution) {
        if (!calorieDonutChart) return;
        
        const totalEaten = distribution.morning + distribution.noon + distribution.evening;
        const totalTarget = (typeof appData !== 'undefined') ? appData.user.target_calories : 2000;
        const remaining = Math.max(0, totalTarget - totalEaten);
        
        // 1. Update Chart
        let data, colors;
        if (totalEaten === 0) {
            data = [1];
            colors = ['#30363D'];
        } else {
            data = [distribution.morning, distribution.noon, distribution.evening, remaining];
            colors = ['#FF9F0A', '#D29922', '#F778BA', '#30363D'];
        }
        
        calorieDonutChart.data.datasets[0].data = data;
        calorieDonutChart.data.datasets[0].backgroundColor = colors;
        calorieDonutChart.update();
        
        // 2. Update Header & Center
        const percentage = totalTarget > 0 ? ((totalEaten / totalTarget) * 100).toFixed(0) : 0;
        
        const totalEl = document.querySelector('.calorie-total-text');
        if(totalEl) totalEl.textContent = `${totalEaten.toFixed(0)} / ${totalTarget.toFixed(0)} kcal`;
        
        const centerEl = document.querySelector('.chart-center-info strong');
        if(centerEl) centerEl.textContent = `${percentage}%`;
        
        // 3. Update Card Values (Text)
        const mVal = document.querySelector('.val-morning');
        if(mVal) mVal.textContent = `${distribution.morning.toFixed(0)} kcal`;

        const nVal = document.querySelector('.val-noon');
        if(nVal) nVal.textContent = `${distribution.noon.toFixed(0)} kcal`;

        const eVal = document.querySelector('.val-evening');
        if(eVal) eVal.textContent = `${distribution.evening.toFixed(0)} kcal`;
    }
    
    // --- Weight Progress Chart ---
    function initializeWeightChart() {
        const ctx = document.getElementById('weightProgressChart');
        if (!ctx) return;
        const labels = ['T1', 'T2', 'T3', 'T4'];
        const data = [72, 71.5, 71, 70]; 
        weightProgressChart = new Chart(ctx.getContext('2d'), {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Cân nặng',
                    data: data,
                    borderColor: '#238636',
                    fill: false,
                    tension: 0.2,
                    pointRadius: 0,
                    borderWidth: 3
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { display: false }, tooltip: { enabled: false } },
                scales: { y: { display: false }, x: { display: false } }
            }
        });
    }

    // --- Body Fat Chart ---
    function initializeFatRateChart() {
        const ctx = document.getElementById('fatRateChart');
        if (!ctx) return;
        fatRateChart = new Chart(ctx.getContext('2d'), {
            type: 'line',
            data: {
                labels: [],
                datasets: [{
                    label: 'Body Fat %',
                    data: [],
                    borderColor: '#FF9F0A',
                    backgroundColor: 'rgba(255, 159, 10, 0.1)',
                    fill: true,
                    tension: 0.2,
                    pointBackgroundColor: '#FF9F0A',
                    pointBorderColor: '#fff',
                    pointHoverRadius: 7,
                    pointHoverBorderWidth: 2,
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    y: { ticks: { display: false, callback: (value) => value + '%' }, grid: { display: false, drawBorder: false } },
                    x: { ticks: { color: '#8B949E', font: { size: 10 } }, grid: { color: 'rgba(174, 174, 178, 0.1)' } }
                }
            }
        });
        fetchFatRateData('7d');
    }
    
    async function fetchFatRateData(period) {
        if (!fatRateChart) return;
        try {
            const response = await fetch(`/api/body_fat_log?period=${period}`);
            if (!response.ok) return;
            const chartData = await response.json();
            
            if (chartData.labels.length === 0) {
                fatRateChart.data.labels = ['No data'];
                fatRateChart.data.datasets[0].data = [];
                document.querySelector('.fat-percentage').textContent = '--.-%';
            } else {
                fatRateChart.data.labels = chartData.labels;
                fatRateChart.data.datasets[0].data = chartData.data;
                const latestData = chartData.data[chartData.data.length - 1];
                const fatPercentageEl = document.querySelector('.fat-percentage');
                if (fatPercentageEl) fatPercentageEl.textContent = `${latestData.toFixed(1)}%`;
            }
            fatRateChart.update();
        } catch (error) {
            console.error('Error fetching fat rate data:', error);
        }
    }
    
    // --- Utility Functions ---
    function escapeHTML(str) {
        if (typeof str !== 'string') return '';
        return str.replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
        }[m]));
    }
    
    function showToast(message) {
        const toast = document.createElement('div');
        toast.className = 'toast-notification';
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(() => { toast.style.opacity = '1'; }, 10);
        setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => { toast.remove(); }, 500); }, 3000);
    }
    
    const style = document.createElement('style');
    style.innerHTML = `
        .toast-notification {
            position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%);
            background-color: #333; color: white; padding: 12px 20px;
            border-radius: 8px; z-index: 2001; opacity: 0; transition: opacity 0.3s;
        }
    `;
    document.head.appendChild(style);
});