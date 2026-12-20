import { api } from '../api.js';
import { showToast, escapeHtml } from '../components/ui.js';

let fitnessData = null;

function populateFitnessProfileForm() {
  if (!fitnessData || !fitnessData.profile) return;
  if (fitnessData.profile.weight) document.getElementById('fit-weight').value = fitnessData.profile.weight;
  if (fitnessData.profile.height) document.getElementById('fit-height').value = fitnessData.profile.height;
  if (fitnessData.profile.goal) document.getElementById('fit-goal').value = fitnessData.profile.goal;
  if (fitnessData.profile.fitnessLevel) document.getElementById('fit-level').value = fitnessData.profile.fitnessLevel;
  if (fitnessData.profile.environment) document.getElementById('fit-environment').value = fitnessData.profile.environment;
  if (fitnessData.profile.equipment) document.getElementById('fit-equipment').value = fitnessData.profile.equipment;
}

export async function exportFitnessHistory() {
  try {
    if (!fitnessData) {
      const res = await api.getFitnessProfile();
      if (res && res.success) {
        fitnessData = res.data;
      }
    }
  } catch (err) {
    showToast(err.message || 'Failed to load fitness history', 'error');
    return;
  }

  if (!fitnessData || !fitnessData.logs || fitnessData.logs.length === 0) {
    showToast('No logged data to export yet.', 'error');
    return;
  }

  const target = fitnessData.plan?.nutritionPlan || {};

  let csvContent = '';
  csvContent += 'Date,Workout Completed,Target Calories,Consumed Calories,Target Protein,Consumed Protein,Target Carbs,Consumed Carbs,Target Fat,Consumed Fat,Notes\n';

  fitnessData.logs.forEach(log => {
    const d = new Date(log.date).toLocaleDateString();
    const workout = log.completedWorkout ? 'Yes' : 'No';
    const tCals = target.dailyCalories || 0;
    const cCals = log.caloriesConsumed || 0;
    const tPro = target.proteinGrams || 0;
    const cPro = log.proteinConsumed || 0;
    const tCarbs = target.carbsGrams || 0;
    const cCarbs = log.carbsConsumed || 0;
    const tFat = target.fatGrams || 0;
    const cFat = log.fatConsumed || 0;
    const notes = log.notes ? `"${String(log.notes).replace(/"/g, '""')}"` : '';

    csvContent += `${d},${workout},${tCals},${cCals},${tPro},${cPro},${tCarbs},${cCarbs},${tFat},${cFat},${notes}\n`;
  });

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', 'fitness_history.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  showToast('Export successful!', 'success');
}

export async function initFitness() {
  try {
    const res = await api.getFitnessProfile();
    if (res && res.success) {
      fitnessData = res.data;
      renderFitnessUI();
    }
  } catch (error) {
    console.error('Error loading fitness data:', error);
    showToast('Failed to load AI Fitness module', 'error');
  }

  document.getElementById('fitness-settings-btn').onclick = () => {
    populateFitnessProfileForm();
    document.getElementById('fitness-dashboard').style.display = 'none';
    document.getElementById('fitness-onboarding').style.display = 'block';
    const cancelBtn = document.getElementById('btn-cancel-profile-edit');
    if (cancelBtn) {
      const hasPlan = Boolean(fitnessData?.plan && Array.isArray(fitnessData.plan.workoutPlan) && fitnessData.plan.workoutPlan.length > 0);
      cancelBtn.style.display = hasPlan ? 'inline-flex' : 'none';
    }
  };

  const cancelEditBtn = document.getElementById('btn-cancel-profile-edit');
  if (cancelEditBtn) {
    cancelEditBtn.onclick = () => {
      document.getElementById('fitness-onboarding').style.display = 'none';
      document.getElementById('fitness-dashboard').style.display = 'block';
    };
  }

  document.getElementById('btn-generate-plan').onclick = generatePlan;

  document.getElementById('btn-log-workout').onclick = async () => {
    const btn = document.getElementById('btn-log-workout');
    const prevHtml = btn.innerHTML;
    let saved = false;
    try {
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';
      const res = await api.logFitnessData({ completedWorkout: true });
      if (res && res.success) {
        saved = true;
        showToast('Workout completed! Great job!', 'success');
        fitnessData = res.data;
        renderFitnessUI();
      } else {
        showToast(res?.message || 'Could not log workout', 'error');
      }
    } catch (e) {
      showToast('Error logging workout', 'error');
    } finally {
      if (!saved) {
        btn.disabled = false;
        btn.innerHTML = prevHtml;
      }
    }
  };

  document.getElementById('btn-log-calories').onclick = async () => {
    const calories = parseInt(document.getElementById('fit-log-calories').value, 10);
    const protein = parseInt(document.getElementById('fit-log-protein').value, 10);
    const carbs = parseInt(document.getElementById('fit-log-carbs').value, 10);
    const fat = parseInt(document.getElementById('fit-log-fat').value, 10);

    if (isNaN(calories) || calories <= 0) {
      showToast('Please enter valid calories', 'error');
      return;
    }

    try {
      const payload = {
        caloriesConsumed: calories,
        proteinConsumed: isNaN(protein) ? undefined : protein,
        carbsConsumed: isNaN(carbs) ? undefined : carbs,
        fatConsumed: isNaN(fat) ? undefined : fat,
      };
      const res = await api.logFitnessData(payload);
      if (res.success) {
        showToast('Nutrition logged!');
        document.getElementById('fit-log-calories').value = '';
        document.getElementById('fit-log-protein').value = '';
        document.getElementById('fit-log-carbs').value = '';
        document.getElementById('fit-log-fat').value = '';
        fitnessData = res.data;
        renderFitnessUI();
      }
    } catch (e) {
      showToast('Error logging nutrition', 'error');
    }
  };

  const fullPlanBtn = document.getElementById('btn-view-full-plan');
  if (fullPlanBtn) {
    fullPlanBtn.onclick = () => {
      const container = document.getElementById('full-plan-container');
      container.style.display = container.style.display === 'none' ? 'block' : 'none';
    };
  }

  const exportBtn = document.getElementById('btn-export-fitness');
  if (exportBtn) {
    exportBtn.onclick = exportFitnessHistory;
  }

  if (!window._fitnessAiListenerAdded) {
    window.addEventListener('ai_refresh_fitness', async () => {
      try {
        const res = await api.getFitnessProfile();
        if (res && res.success) {
          fitnessData = res.data;
          renderFitnessUI();
        }
      } catch (e) {
        console.error('Failed to refresh fitness data');
      }
    });
    window._fitnessAiListenerAdded = true;
  }
}

function renderFitnessUI() {
  const onboarding = document.getElementById('fitness-onboarding');
  const dashboard = document.getElementById('fitness-dashboard');

  if (!fitnessData || !fitnessData.plan || !Array.isArray(fitnessData.plan.workoutPlan) || fitnessData.plan.workoutPlan.length === 0) {
    onboarding.style.display = 'block';
    dashboard.style.display = 'none';

    populateFitnessProfileForm();
  } else {
    onboarding.style.display = 'none';
    dashboard.style.display = 'block';
    const cancelBtn = document.getElementById('btn-cancel-profile-edit');
    if (cancelBtn) cancelBtn.style.display = 'none';

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayLog = (fitnessData.logs || []).find(l => {
      const logDate = new Date(l.date);
      logDate.setHours(0, 0, 0, 0);
      return logDate.getTime() === today.getTime();
    });

    const nutrition = fitnessData.plan.nutritionPlan;
    if (nutrition) {
      const loggedCals = todayLog?.caloriesConsumed || 0;
      const loggedPro = todayLog?.proteinConsumed || 0;
      const loggedCarbs = todayLog?.carbsConsumed || 0;
      const loggedFat = todayLog?.fatConsumed || 0;

      document.getElementById('fit-calories').textContent = `${loggedCals} / ${nutrition.dailyCalories} kcal`;
      document.getElementById('fit-protein').textContent = `${loggedPro} / ${nutrition.proteinGrams}g`;
      document.getElementById('fit-carbs').textContent = `${loggedCarbs} / ${nutrition.carbsGrams}g`;
      document.getElementById('fit-fat').textContent = `${loggedFat} / ${nutrition.fatGrams}g`;
    }

    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const todayName = days[new Date().getDay()];

    const workoutPlan = fitnessData.plan.workoutPlan;
    const todayWorkout = workoutPlan.find(w => w.day === todayName) || workoutPlan[0] || { focus: 'Rest Day', exercises: [] };

    document.getElementById('fit-today-focus').textContent = `${todayName}: ${todayWorkout.focus || 'Rest Day'}`;

    const ul = document.getElementById('fit-today-exercises');
    ul.innerHTML = '';
    const exercises = todayWorkout.exercises || [];
    if (exercises.length === 0) {
      const li = document.createElement('li');
      li.textContent = 'Active recovery / mobility rest day';
      ul.appendChild(li);
    } else {
      exercises.forEach(ex => {
        const li = document.createElement('li');
        li.textContent = ex;
        ul.appendChild(li);
      });
    }

    const logBtn = document.getElementById('btn-log-workout');
    if (todayLog && todayLog.completedWorkout) {
      logBtn.innerHTML = '<i class="fa-solid fa-check-double"></i> Completed';
      logBtn.classList.remove('btn-secondary');
      logBtn.classList.add('btn-primary');
      logBtn.disabled = true;
    } else {
      logBtn.innerHTML = '<i class="fa-solid fa-check"></i> Mark Completed';
      logBtn.classList.add('btn-secondary');
      logBtn.classList.remove('btn-primary');
      logBtn.disabled = false;
    }

    const fullPlanContent = document.getElementById('full-plan-content');
    let planHtml = '<h3 style="margin-bottom: 1rem;">Your Weekly Plan</h3>';
    workoutPlan.forEach(day => {
      planHtml += `
        <div style="margin-bottom: 1rem; padding-bottom: 0.5rem; border-bottom: 1px solid var(--card-border);">
          <strong style="color: var(--primary-color);">${escapeHtml(day.day)}</strong>: ${escapeHtml(day.focus)}
          <ul style="margin-top: 0.5rem; color: var(--text-muted); padding-left: 1rem; list-style: circle;">
            ${(day.exercises || []).map(e => `<li>${escapeHtml(e)}</li>`).join('')}
          </ul>
        </div>
      `;
    });
    if (fullPlanContent) fullPlanContent.innerHTML = planHtml;
  }
}

async function generatePlan() {
  const weight = document.getElementById('fit-weight').value;
  const height = document.getElementById('fit-height').value;
  const goal = document.getElementById('fit-goal').value;
  const level = document.getElementById('fit-level').value;
  const env = document.getElementById('fit-environment').value;
  const equip = document.getElementById('fit-equipment').value;

  if (!weight || !height || Number(weight) <= 0 || Number(height) <= 0) {
    showToast('Please enter valid weight and height', 'error');
    return;
  }

  try {
    const btn = document.getElementById('btn-generate-plan');
    const loading = document.getElementById('fitness-loading');

    btn.style.display = 'none';
    loading.style.display = 'block';

    await api.saveFitnessProfile({
      weight: Number(weight),
      height: Number(height),
      goal,
      fitnessLevel: level,
      environment: env,
      equipment: equip
    });

    const res = await api.generateFitnessPlan();
    if (res.success) {
      fitnessData = res.data;
      renderFitnessUI();
      showToast('AI Plan generated successfully!', 'success');
    }
  } catch (error) {
    console.error(error);
    showToast('Failed to generate AI plan', 'error');
  } finally {
    document.getElementById('btn-generate-plan').style.display = 'block';
    document.getElementById('fitness-loading').style.display = 'none';
  }
}
