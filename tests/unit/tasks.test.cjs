const { addTask, removeTask, removeCompletedTasks, readTasks, parseTasks, toggleTask, countRemainingTasks } = require('../../public/tasks.js');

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

test('removes only completed tasks while preserving survivor order and input', () => {
  const tasks = Object.freeze([
    Object.freeze({ id: 'a', title: 'A', completed: true }),
    Object.freeze({ id: 'b', title: 'B', completed: false }),
    Object.freeze({ id: 'c', title: 'C', completed: true }),
    Object.freeze({ id: 'd', title: 'D', completed: 'true' }),
  ]);

  const remaining = removeCompletedTasks(tasks);
  expect(remaining).toHaveLength(2);
  expect(remaining[0]).toBe(tasks[1]);
  expect(remaining[1]).toBe(tasks[3]);
});

test('returns a new array for empty, fully completed and fully incomplete lists', () => {
  const incomplete = readTasks('[{"id":"legacy","title":"이전 할 일"}]');
  expect(incomplete).toEqual([{ id: 'legacy', title: '이전 할 일', completed: false }]);

  for (const [tasks, expected] of [
    [[], []],
    [[{ completed: true }, { completed: true }], []],
    [incomplete, incomplete],
  ]) {
    const result = removeCompletedTasks(tasks);
    expect(result).toEqual(expected);
    expect(result).not.toBe(tasks);
  }
});
