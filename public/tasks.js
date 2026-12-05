(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TaskLogic = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  function parseTasks(value) {
    try {
      const parsed = JSON.parse(value == null ? '[]' : value);
      if (!Array.isArray(parsed)) return { tasks: [], recovered: true };
      const ids = new Set();
      const tasks = [];
      let recovered = false;
      for (const task of parsed) {
        if (!task || typeof task.id !== 'string' || !task.id.trim() || ids.has(task.id) ||
          typeof task.title !== 'string' || !task.title.trim() || task.title.trim().length > 100) {
          recovered = true;
          continue;
        }
        const title = task.title.trim();
        if (title !== task.title) recovered = true;
        ids.add(task.id);
        tasks.push({ id: task.id, title, completed: task.completed === true });
      }
      return { tasks, recovered };
    } catch {
      return { tasks: [], recovered: true };
    }
  }

  function readTasks(value) {
    return parseTasks(value).tasks;
  }

  function addTask(tasks, title, id) {
    const cleaned = title.trim();
    if (!cleaned || cleaned.length > 100) throw new Error('할 일은 1자 이상 100자 이하로 입력해 주세요.');
    return [...tasks, { id, title: cleaned, completed: false }];
  }

  function toggleTask(tasks, id) {
    return tasks.map((task) => task.id === id ? { ...task, completed: !task.completed } : task);
  }

  function removeTask(tasks, id) {
    return tasks.filter((task) => task.id !== id);
  }

  function filterTasks(tasks, view) {
    if (view === 'active') return tasks.filter((task) => task.completed !== true);
    if (view === 'completed') return tasks.filter((task) => task.completed === true);
    return tasks.slice();
  }

  function countRemainingTasks(tasks) {
    return tasks.reduce((count, task) => count + (task.completed === true ? 0 : 1), 0);
  }

  function calculateCompletionRate(tasks) {
    if (tasks.length === 0) return 0;
    return Math.round(((tasks.length - countRemainingTasks(tasks)) / tasks.length) * 100);
  }

  return { parseTasks, readTasks, addTask, toggleTask, removeTask, filterTasks, countRemainingTasks, calculateCompletionRate };
});
