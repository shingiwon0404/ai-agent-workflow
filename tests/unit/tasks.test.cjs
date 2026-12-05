const { addTask, removeTask, readTasks, parseTasks, toggleTask, filterTasks, countRemainingTasks, calculateCompletionRate } = require('../../public/tasks.js');

test('adds a trimmed task without mutating the old list', () => {
  const original = [];
  expect(addTask(original, '  문서 작성  ', 'a')).toEqual([{ id: 'a', title: '문서 작성', completed: false }]);
  expect(original).toEqual([]);
});

test('parsing exposes corruption while preserving valid items and rejecting duplicate ids', () => {
  expect(parseTasks(null)).toEqual({ tasks: [], recovered: false });
  expect(parseTasks('{oops')).toEqual({ tasks: [], recovered: true });
  expect(parseTasks('')).toEqual({ tasks: [], recovered: true });
  expect(parseTasks('{}')).toEqual({ tasks: [], recovered: true });
  const data = [{ id: 'a', title: '  valid  ', completed: true }, { id: 'a', title: 'duplicate' },
    { id: 'b', title: ' ' }, { id: '', title: 'bad id' }, { id: 'c', title: 'x'.repeat(101) }, null];
  expect(parseTasks(JSON.stringify(data))).toEqual({ tasks: [{ id: 'a', title: 'valid', completed: true }], recovered: true });
});

test('rejects empty and overlong titles', () => {
  expect(() => addTask([], '  ', 'a')).toThrow();
  expect(() => addTask([], 'x'.repeat(101), 'a')).toThrow();
});

test('removes only the selected task', () => {
  const tasks = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }];
  expect(removeTask(tasks, 'a')).toEqual([{ id: 'b', title: 'B' }]);
});

test('recovers from invalid stored data', () => {
  expect(readTasks('{oops')).toEqual([]);
  expect(readTasks('{}')).toEqual([]);
  expect(readTasks('[{"id":"a","title":"A"},null,{"title":"bad"}]')).toEqual([{ id: 'a', title: 'A', completed: false }]);
});

test('toggles only the selected task and preserves both states in storage', () => {
  const original = [
    { id: 'a', title: 'A', completed: false },
    { id: 'b', title: 'B', completed: false },
  ];
  const completed = toggleTask(original, 'a');

  expect(original[0].completed).toBe(false);
  expect(completed).toEqual([{ ...original[0], completed: true }, original[1]]);
  expect(readTasks(JSON.stringify(completed))).toEqual(completed);
  expect(toggleTask(completed, 'a')).toEqual(original);
  expect(removeTask(completed, 'a')).toEqual([original[1]]);
});

test('only a stored boolean true marks a task complete', () => {
  const tasks = [undefined, false, true, 'true', 1].map((completed, index) => ({
    id: String(index),
    title: '할 일',
    completed,
  }));

  expect(readTasks(JSON.stringify(tasks))).toEqual(
    tasks.map((task, index) => ({ ...task, completed: index === 2 })),
  );
});

test('returns zero remaining tasks for empty and fully completed lists', () => {
  expect(countRemainingTasks([])).toBe(0);
  expect(countRemainingTasks([{ completed: true }, { completed: true }])).toBe(0);
});

test('excludes only boolean true without changing the input list', () => {
  const tasks = [{ completed: true }, { completed: false }, {}, { completed: 'true' }];
  const original = tasks.map(task => ({ ...task }));

  expect(countRemainingTasks(tasks)).toBe(3);
  expect(tasks).toEqual(original);
});

test.each([
  [[], 0],
  [[true, false], 50],
  [[true, true], 100],
  [[true, false, false], 33],
  [[true, true, false], 67],
])('calculates completion for %j as %i%% without mutating tasks', (completedStates, expectedRate) => {
  const original = completedStates.map((completed, index) => ({
    id: String(index),
    title: `Task ${index}`,
    completed,
  }));
  const tasks = Object.freeze(original.map(task => Object.freeze({ ...task })));

  expect(calculateCompletionRate(tasks)).toBe(expectedRate);
  expect(tasks).toEqual(original);
});

test.each(['all', 'active', 'completed'])('filters an empty list in %s view', (view) => {
  expect(filterTasks(Object.freeze([]), view)).toEqual([]);
});

test.each([
  ['all', ['a', 'b', 'c', 'd']],
  ['active', ['b', 'd']],
  ['completed', ['a', 'c']],
])('filters a mixed list in %s view without changing it', (view, ids) => {
  const original = [
    { id: 'a', completed: true },
    { id: 'b', completed: false },
    { id: 'c', completed: true },
    { id: 'd', completed: 'true' },
  ];
  const tasks = Object.freeze(original.map((task) => Object.freeze({ ...task })));

  expect(filterTasks(tasks, view).map((task) => task.id)).toEqual(ids);
  expect(tasks).toEqual(original);
});
