const storageKey = 'small-steps.tasks.v1';
const form = document.querySelector('#task-form');
const input = document.querySelector('#task-title');
const list = document.querySelector('#task-list');
const count = document.querySelector('#task-count');
const remainingCount = document.querySelector('#remaining-count');
const completionRate = document.querySelector('#completion-rate');
const empty = document.querySelector('#empty-state');
const noMatches = document.querySelector('#no-matches');
const viewSelect = document.querySelector('#task-view');
const message = document.querySelector('#message');
let view = 'all';
let tasks;
let recoveryNotice = '';
let pendingRecovery = null;
let storageReadDenied = false;

try {
  const raw = localStorage.getItem(storageKey);
  const parsed = TaskLogic.parseTasks(raw);
  tasks = parsed.tasks;
  if (parsed.recovered) {
    recoveryNotice = '저장된 목록 일부가 손상되어 복구했어요. 다음 저장 전에 원본을 백업합니다.';
    pendingRecovery = { raw, key: null };
    message.textContent = recoveryNotice;
  }
} catch {
  tasks = [];
  storageReadDenied = true;
  recoveryNotice = '브라우저 저장 공간을 사용할 수 없어 새로고침하면 목록이 사라질 수 있어요.';
  message.textContent = recoveryNotice;
}

function saveTasks() {
  if (storageReadDenied) {
    message.textContent = recoveryNotice;
    return;
  }
  if (pendingRecovery) {
    try {
      pendingRecovery.key ||= `${storageKey}.recovery.${crypto.randomUUID()}`;
      localStorage.setItem(pendingRecovery.key, pendingRecovery.raw);
      pendingRecovery = null;
      recoveryNotice = '저장된 목록을 복구했고 손상된 원본을 백업했어요.';
    } catch {
      message.textContent = '손상된 원본을 백업하지 못해 저장을 중단했어요. 원본은 유지되며 새 목록은 새로고침하면 사라질 수 있어요.';
      return;
    }
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(tasks));
    message.textContent = recoveryNotice;
  } catch {
    message.textContent = '목록을 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.';
  }
}

function renderTaskProgress() {
  remainingCount.textContent = `남은 일 ${TaskLogic.countRemainingTasks(tasks)}개`;
  completionRate.textContent = `완료율 ${TaskLogic.calculateCompletionRate(tasks)}%`;
}

function render() {
  const visibleTasks = TaskLogic.filterTasks(tasks, view);
  list.replaceChildren();
  for (const task of visibleTasks) {
    const item = document.createElement('li');
    item.className = 'task';
    const label = document.createElement('label');
    label.className = 'task-label';
    const checkbox = document.createElement('input');
    checkbox.className = 'task-checkbox';
    checkbox.type = 'checkbox';
    checkbox.checked = task.completed;
    checkbox.addEventListener('change', () => {
      tasks = TaskLogic.toggleTask(tasks, task.id);
      message.textContent = recoveryNotice;
      saveTasks();
      if (view === 'all') {
        renderTaskProgress();
      } else {
        render();
        viewSelect.focus();
      }
    });
    const title = document.createElement('span');
    title.className = 'task-title';
    title.textContent = task.title;
    const remove = document.createElement('button');
    remove.className = 'delete-button';
    remove.type = 'button';
    remove.textContent = '삭제';
    remove.setAttribute('aria-label', `${task.title} 삭제`);
    remove.addEventListener('click', () => {
      tasks = TaskLogic.removeTask(tasks, task.id);
      message.textContent = recoveryNotice;
      saveTasks();
      render();
    });
    label.append(checkbox, title);
    item.append(label, remove);
    list.append(item);
  }
  count.textContent = `${tasks.length}개`;
  renderTaskProgress();
  empty.hidden = tasks.length > 0;
  noMatches.hidden = tasks.length === 0 || visibleTasks.length > 0;
}

viewSelect.value = view;
viewSelect.addEventListener('change', () => {
  view = viewSelect.value;
  render();
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    tasks = TaskLogic.addTask(tasks, input.value, crypto.randomUUID());
    input.value = '';
    message.textContent = recoveryNotice;
    saveTasks();
    render();
    input.focus();
  } catch (error) {
    message.textContent = error.message;
  }
});

render();
