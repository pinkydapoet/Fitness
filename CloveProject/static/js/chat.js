
document.addEventListener('DOMContentLoaded', () => {

    const chatForm = document.getElementById('chat-form');
    const chatInput = document.getElementById('chat-input');
    const chatBox = document.getElementById('chat-box');
    const attachBtn = document.getElementById('attach-btn');
    const imageUpload = document.getElementById('chat-image-upload');
    const previewContainer = document.getElementById('chat-image-preview-container');
    const pendingPrompt = localStorage.getItem('pendingChatPrompt');
    if (pendingPrompt) {
        // Clear it so it doesn't run again on refresh
        localStorage.removeItem('pendingChatPrompt');
        
        // Set input value
        if (chatInput) {
            chatInput.value = pendingPrompt;
            // Auto-submit
            if (chatForm) {
                // Small delay to ensure page is ready
                setTimeout(() => {
                    chatForm.dispatchEvent(new Event('submit'));
                }, 500);
            }
        }
    }
    let stagedImageFiles = [];

    if (chatBox) {
        chatBox.scrollTop = chatBox.scrollHeight;
    }
    
    if (chatInput) {
        chatInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                chatForm.dispatchEvent(new Event('submit'));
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
                    const response = await fetch('/api/analyze_image', {
                        method: 'POST',
                        body: formData
                    });
                    removeThinkingMessage();
                    if (!response.ok) throw new Error((await response.json()).error);
                    
                    const data = await response.json();
                    addChatMessageToBox(data.response_html, 'ai-msg');
                    addMealTypeSelector(data); 
                } catch (error) {
                    console.error('Error analyzing image:', error);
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
                    console.error('Error fetching AI response:', error);
                    removeThinkingMessage();
                    addChatMessageToBox(`Sorry, I had trouble connecting: ${error.message}`, 'ai-msg');
                }
            }
        });
    }

    if (chatBox) {
        chatBox.addEventListener('click', async (e) => {
            if (e.target.classList.contains('meal-type-btn')) {
                e.preventDefault();
                
                const button = e.target;
                const buttonContainer = button.parentElement;
                
                const mealType = button.dataset.mealType;
                const foodName = button.dataset.foodName;
                const analysis = button.dataset.analysis;
                const nutrition = JSON.parse(button.dataset.nutrition);
                
                buttonContainer.querySelectorAll('.meal-type-btn').forEach(btn => {
                    btn.disabled = true;
                    btn.style.opacity = '0.5';
                });
                button.textContent = 'Logging...';
                
                try {
                    const response = await fetch('/api/log_analyzed_meal', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            mealType: mealType,
                            foodName: foodName,
                            nutrition: nutrition,
                            analysis: analysis
                        })
                    });
                    
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.error);
                    
                    buttonContainer.parentElement.remove();
                    
                    addChatMessageToBox(data.confirmation_html, 'ai-msg');
                    
                } catch (error) {
                    console.error('Error logging meal:', error);
                    buttonContainer.querySelectorAll('.meal-type-btn').forEach(btn => {
                        btn.disabled = false;
                        btn.style.opacity = '1';
                    });
                    button.textContent = `Error. Retry?`;
                    addChatMessageToBox(`Sorry, I couldn't log that: ${error.message}`, 'ai-msg');
                }
            }
        });
    }

    if (attachBtn) {
        attachBtn.addEventListener('click', (e) => {
            e.preventDefault();
            imageUpload.click();
        });
    }

    if (imageUpload) {
        imageUpload.addEventListener('change', (e) => {
            e.preventDefault();
            if (imageUpload.files && imageUpload.files.length > 0) {
                if (imageUpload.files.length > 1) {
                    alert('Please upload one image at a time.');
                }
                const files = Array.from(imageUpload.files).slice(0, 1);
                stagedImageFiles = files;
                showImagePreviews(files);
            }
        });
    }

    function showImagePreviews(files) {
        if (!previewContainer) return;
        previewContainer.innerHTML = '';
        previewContainer.classList.remove('hidden');
        
        const clearButton = document.createElement('button');
        clearButton.id = 'remove-image-btn';
        clearButton.className = 'button secondary';
        clearButton.type = 'button';
        clearButton.textContent = 'Clear Image';
        clearButton.onclick = clearImagePreview;
        previewContainer.appendChild(clearButton);
        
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
    
    function addMealTypeSelector(analysisData) {
        const nutritionJson = JSON.stringify(analysisData.nutrition);
        const buttonsHtml = `
            <div class="meal-selector-question">What meal was this?</div>
            <div class="meal-selector-buttons">
                <button class="button secondary meal-type-btn" 
                        data-meal-type="morning" 
                        data-food-name="${escapeHTML(analysisData.foodName)}"
                        data-analysis="${escapeHTML(analysisData.response_markdown)}"
                        data-nutrition='${escapeHTML(nutritionJson)}'>
                    🍳 Breakfast
                </button>
                <button class="button secondary meal-type-btn" 
                        data-meal-type="noon" 
                        data-food-name="${escapeHTML(analysisData.foodName)}"
                        data-analysis="${escapeHTML(analysisData.response_markdown)}"
                        data-nutrition='${escapeHTML(nutritionJson)}'>
                    ☀️ Lunch
                </button>
                <button class="button secondary meal-type-btn" 
                        data-meal-type="evening" 
                        data-food-name="${escapeHTML(analysisData.foodName)}"
                        data-analysis="${escapeHTML(analysisData.response_markdown)}"
                        data-nutrition='${escapeHTML(nutritionJson)}'>
                    🌙 Dinner
                </button>
            </div>
        `;
        addChatMessageToBox(buttonsHtml, 'ai-msg');
    }

    function addChatMessageToBox(message, className, isThinking = false) {
        if (!chatBox) return;
        const msgDiv = document.createElement('div');
        msgDiv.className = className;
        
        if (isThinking) {
            msgDiv.id = 'thinking-message';
            msgDiv.textContent = message;
        } else {
            msgDiv.innerHTML = message;
        }

        chatBox.appendChild(msgDiv);
        chatBox.scrollTop = chatBox.scrollHeight;
    }

    function removeThinkingMessage() {
        const thinkingMsg = document.getElementById('thinking-message');
        if (thinkingMsg) thinkingMsg.remove();
    }
    
    function escapeHTML(str) {
        if (typeof str !== 'string') return '';
        return str.replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
        }[m]));
    }
});