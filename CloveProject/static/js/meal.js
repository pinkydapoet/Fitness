document.addEventListener('DOMContentLoaded', () => {
    // Lấy dữ liệu từ thẻ script
    const dataElement = document.getElementById('meal-data');
    if (!dataElement) return;

    const mealData = JSON.parse(dataElement.textContent);
    
    // Vẽ biểu đồ Donut
    const ctx = document.getElementById('mealPageDonutChart');
    if (ctx) {
        new Chart(ctx.getContext('2d'), {
            type: 'doughnut',
            data: {
                labels: ['Sáng', 'Trưa', 'Tối', 'Snack'],
                datasets: [{
                    data: [
                        mealData.morning,
                        mealData.noon,
                        mealData.evening,
                        mealData.snack
                    ],
                    backgroundColor: [
                        '#FF9F0A', // Morning (Orange)
                        '#D29922', // Noon (Yellow)
                        '#8A2BE2', // Evening (Purple)
                        '#238636'  // Snack (Green)
                    ],
                    borderWidth: 0,
                    hoverOffset: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '70%',
                plugins: {
                    legend: { display: false }
                }
            }
        });
    }
});